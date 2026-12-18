import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react'
import { unbiasedRandomIndex } from '@/features/admin/raffle/raffle-random'
import type { RafflePoolEntry } from '@/types/db'

export type WheelCanvasHandle = {
  spin: () => void
}

type WheelCanvasProps = {
  entries: RafflePoolEntry[]
  locked: boolean
  onSpinStart: () => void
  onWinner: (entry: RafflePoolEntry) => void
}

const SLICE_COLORS = ['#e63946', '#1d3557', '#2a9d8f', '#f4a261', '#6a4c93', '#ffd166']
const LIGHT_SLICES = new Set(['#ffd166', '#f4a261'])
const STEP_MIN = 0.12
const STEP_MAX = 0.24
const SPIN_DURATION_MS = 9000
const STEP_RAMP_IN_MS = 180
const REVEAL_PAUSE_MS = 700
const MIN_ENTRIES_TO_SPIN = 2

// Label fitting: keep names readable by shrinking them uniformly rather than
// squashing long names horizontally with fillText's maxWidth.
const LABEL_FONT_WEIGHT = 800
const LABEL_FONT_FAMILY = 'system-ui, sans-serif'
const LABEL_WIDTH_RATIO = 0.56 // glyph height as a fraction of slice rim width
const LABEL_INNER_FACTOR = 0.78 // keep slice width >= 1.56x font size along the label
const LABEL_OUTER_INSET = 0.95 // inset label from the rim
const LABEL_MIN_FONT_SIZE = 8
const nameWidthCache = new Map<string, number>()

function measureNameRatio(ctx: CanvasRenderingContext2D, name: string) {
  let ratio = nameWidthCache.get(name)
  if (ratio === undefined) {
    ctx.font = `${LABEL_FONT_WEIGHT} 100px ${LABEL_FONT_FAMILY}`
    ratio = ctx.measureText(name).width / 100
    nameWidthCache.set(name, ratio)
  }
  return ratio
}

function wheelGeometry(width: number, height: number) {
  return {
    cx: width / 2,
    cy: height / 2,
    // Leave room for the pointer triangle at cx + radius + 40.
    radius: Math.max(10, Math.min(height * 0.46, width * 0.5 - 56)),
  }
}

// Angle of a point d slices away from the pointer: wide near the pointer,
// squeezed at the back of the wheel.
function makeAngleMapper(n: number, step: number): (d: number) => number {
  const half = n / 2
  const even = Math.PI / half
  const low = even * 0.4

  // Below this step the fisheye formula has a non-positive denominator.
  // At step === low it converges exactly to the linear mapping, so switching
  // here is visually continuous while the step animates.
  if (step <= low) {
    return (d) => d * even
  }

  const B = Math.PI - low * half
  const K = B / (step - low)
  const denominator = 1 - Math.exp(-half / K)

  function ang(d: number): number {
    if (Math.abs(d) > half) {
      const g = Math.sign(d)
      return ang(d - g * n) + g * 2 * Math.PI
    }
    return (
      Math.sign(d) *
      (low * Math.abs(d) + (B * (1 - Math.exp(-Math.abs(d) / K))) / denominator)
    )
  }

  return ang
}

function drawWheel(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  entries: RafflePoolEntry[],
  pos: number,
  step: number,
) {
  ctx.clearRect(0, 0, width, height)

  const n = entries.length
  if (n === 0) return

  const { cx, cy, radius } = wheelGeometry(width, height)
  const ang = makeAngleMapper(n, step)
  const half = n / 2

  for (let i = 0; i < n; i += 1) {
    const d = ((((i + 0.5 - pos + half) % n) + n) % n) - half
    const a = ang(d - 0.5)
    const b = ang(d + 0.5)
    const rimWidth = (b - a) * radius
    const color = SLICE_COLORS[i % SLICE_COLORS.length]

    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.arc(cx, cy, radius, a, b)
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()

    if (rimWidth > 6) {
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1
      ctx.stroke()
    }

    const widthFont = Math.min(rimWidth * LABEL_WIDTH_RATIO, radius * 0.11)
    if (widthFont < LABEL_MIN_FONT_SIZE) continue

    const mid = (a + b) / 2
    const halfAngle = (b - a) / 2
    const textOuter = radius * LABEL_OUTER_INSET
    const nameRatio = measureNameRatio(ctx, entries[i].name)

    // Fit the label inside the wedge by shrinking the font uniformly:
    // - across the slice, keep room on both sides of the glyphs
    //   (slice width at radial distance x is 2 * x * tan(halfAngle));
    // - inward, stop before the center hub.
    // Never compress the text horizontally, so letter/word spacing stays
    // natural instead of squashing long names into unreadable shapes.
    const tanHalf = Math.max(Math.tan(Math.min(halfAngle, Math.PI / 2 - 0.001)), 0.001)
    const radialFont = textOuter / (nameRatio + LABEL_INNER_FACTOR / tanHalf)
    const hubClear = radius * 0.2 + Math.max(10, radius * 0.03)
    const hubFont = (textOuter - hubClear) / nameRatio
    const fontSize = Math.min(widthFont, radialFont, hubFont)
    if (fontSize < LABEL_MIN_FONT_SIZE) continue

    const flipped = Math.cos(mid) < 0
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(flipped ? mid + Math.PI : mid)
    ctx.fillStyle = LIGHT_SLICES.has(color) ? '#000000' : '#ffffff'
    ctx.font = `${LABEL_FONT_WEIGHT} ${fontSize}px ${LABEL_FONT_FAMILY}`
    ctx.textAlign = flipped ? 'left' : 'right'
    ctx.textBaseline = 'middle'
    const textX = flipped ? -textOuter : textOuter
    ctx.fillText(entries[i].name, textX, 0)
    ctx.restore()
  }

  ctx.beginPath()
  ctx.arc(cx, cy, radius * 0.2, 0, Math.PI * 2)
  ctx.fillStyle = '#14213d'
  ctx.fill()
  ctx.lineWidth = 6
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()

  ctx.fillStyle = '#ffd60a'
  ctx.font = `800 ${Math.max(10, radius * 0.075)}px system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('SPIN', cx, cy, radius * 0.32)

  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.lineWidth = 6
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(cx + radius - 14, cy)
  ctx.lineTo(cx + radius + 40, cy - 30)
  ctx.lineTo(cx + radius + 40, cy + 30)
  ctx.closePath()
  ctx.fillStyle = '#ffd60a'
  ctx.fill()
  ctx.lineWidth = 4
  ctx.strokeStyle = '#000000'
  ctx.stroke()
}

export const WheelCanvas = forwardRef<WheelCanvasHandle, WheelCanvasProps>(function WheelCanvas(
  { entries, locked, onSpinStart, onWinner },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const entriesRef = useRef(entries)
  const lockedRef = useRef(locked)
  const onSpinStartRef = useRef(onSpinStart)
  const onWinnerRef = useRef(onWinner)
  const sizeRef = useRef({ width: 0, height: 0, dpr: 1 })
  const posRef = useRef(0)
  const stepRef = useRef(STEP_MAX)
  const spinningRef = useRef(false)
  const spinSnapshotRef = useRef<RafflePoolEntry[] | null>(null)
  const rafRef = useRef<number | null>(null)
  const timeoutRef = useRef<number | null>(null)

  useEffect(() => {
    entriesRef.current = entries
    lockedRef.current = locked
    onSpinStartRef.current = onSpinStart
    onWinnerRef.current = onWinner
  })

  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const { width, height, dpr } = sizeRef.current
    if (width === 0 || height === 0) return

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const activeEntries = spinSnapshotRef.current ?? entriesRef.current
    drawWheel(ctx, width, height, activeEntries, posRef.current, stepRef.current)
  }, [])

  const updateSize = useCallback(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas) return

    const rect = container.getBoundingClientRect()
    const width = Math.max(1, Math.round(rect.width))
    const height = Math.max(1, Math.round(rect.height))
    const dpr = window.devicePixelRatio || 1
    const prev = sizeRef.current

    if (prev.width !== width || prev.height !== height || prev.dpr !== dpr) {
      sizeRef.current = { width, height, dpr }
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
    }

    redraw()
  }, [redraw])

  const startSpin = useCallback(() => {
    if (spinningRef.current || lockedRef.current) return

    const list = entriesRef.current
    const n = list.length
    if (n < MIN_ENTRIES_TO_SPIN) return

    spinningRef.current = true
    spinSnapshotRef.current = list
    onSpinStartRef.current()

    // Fair draw: the winner is fixed before any animation starts.
    const winnerIndex = unbiasedRandomIndex(n)
    const from = posRef.current
    let distance = (((winnerIndex + 0.5 - from) % n) + n) % n
    // Keep the spin to a sensible number of turns for both tiny and large pools.
    const minDistance = Math.min(250, n * 2)
    while (distance < minDistance) distance += n
    // Cosmetic only: lands somewhere inside the winning slice (+/-0.35 of a
    // slice around its center), never changes which entry was selected.
    distance += (Math.random() - 0.5) * 0.7

    let startTime: number | null = null

    const finish = () => {
      const snapshot = spinSnapshotRef.current
      const winnerEntry = snapshot ? snapshot[winnerIndex] : null
      if (snapshot) {
        posRef.current = ((from + distance) % snapshot.length + snapshot.length) % snapshot.length
      }
      spinningRef.current = false
      spinSnapshotRef.current = null
      rafRef.current = null
      timeoutRef.current = null
      stepRef.current = STEP_MAX
      if (winnerEntry) onWinnerRef.current(winnerEntry)
      redraw()
    }

    const tick = (now: number) => {
      if (startTime === null) startTime = now
      const progress = Math.min(1, Math.max(0, (now - startTime) / SPIN_DURATION_MS))
      const eased = 1 - Math.pow(1 - progress, 4)
      posRef.current = from + distance * eased

      const smooth = progress * progress * (3 - 2 * progress)
      const target = STEP_MIN + (STEP_MAX - STEP_MIN) * smooth
      // Ease out of the resting fisheye over the first few frames so the
      // wheel does not snap to linear on the very first animation frame.
      const downBlend = Math.min(1, (progress * SPIN_DURATION_MS) / STEP_RAMP_IN_MS)
      stepRef.current = STEP_MAX + (target - STEP_MAX) * downBlend
      redraw()

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick)
        return
      }

      rafRef.current = null
      timeoutRef.current = window.setTimeout(finish, REVEAL_PAUSE_MS)
    }

    rafRef.current = requestAnimationFrame(tick)
  }, [redraw])

  useImperativeHandle(ref, () => ({ spin: startSpin }), [startSpin])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const observer = new ResizeObserver(() => updateSize())
    observer.observe(container)
    updateSize()

    const handleWindowResize = () => updateSize()
    window.addEventListener('resize', handleWindowResize)

    return () => {
      observer.disconnect()
      window.removeEventListener('resize', handleWindowResize)
    }
  }, [updateSize])

  useEffect(() => {
    redraw()
  }, [entries, redraw])

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current)
    }
  }, [])

  return (
    <div ref={containerRef} className="absolute inset-0">
      <canvas
        ref={canvasRef}
        aria-hidden
        className="block h-full w-full cursor-pointer select-none"
        onClick={() => {
          if (lockedRef.current) return
          startSpin()
        }}
      />
    </div>
  )
})
