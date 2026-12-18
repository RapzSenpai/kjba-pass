import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowLeft, List, Maximize2, Minimize2, RefreshCw, Search, Shuffle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { fetchRafflePool, RAFFLE_POOL_QUERY_KEY } from '@/features/admin/raffle/raffle-queries'
import { cn } from '@/lib/utils'
import { unbiasedRandomIndex } from '@/features/admin/raffle/raffle-random'
import { WheelCanvas, type WheelCanvasHandle } from '@/features/admin/raffle/wheel-canvas'
import { supabase } from '@/lib/supabase'
import type { AdminResult, RafflePoolEntry } from '@/types/db'

const DEFAULT_PRIZE = 'Raffle prize'
const MAX_PRIZE_LENGTH = 120
const POOL_REFRESH_MS = 5000
const EMPTY_ENTRIES: RafflePoolEntry[] = []
const CONFETTI_COLORS = ['#e63946', '#1d3557', '#2a9d8f', '#f4a261', '#6a4c93', '#ffd166']

function padGuestNo(guestNo: number): string {
  return String(guestNo).padStart(2, '0')
}

function shuffleEntries(entries: RafflePoolEntry[]): RafflePoolEntry[] {
  const next = [...entries]
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = unbiasedRandomIndex(i + 1)
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  return next
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return Boolean(
    target.closest(
      'input, textarea, select, button, a, summary, [contenteditable], [role="button"], [role="textbox"], [role="dialog"]',
    ),
  )
}

function isSpaceKey(event: KeyboardEvent): boolean {
  return event.code === 'Space' || event.key === ' '
}

type ConfettiParticle = {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  rotation: number
  spin: number
  color: string
}

function ConfettiBurst() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = window.devicePixelRatio || 1
    const width = window.innerWidth
    const height = window.innerHeight
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)

    // Purely visual randomness; never involved in winner selection.
    const particles: ConfettiParticle[] = Array.from({ length: 160 }, () => {
      const angle = Math.random() * Math.PI * 2
      const speed = 260 + Math.random() * 520
      return {
        x: width / 2,
        y: height * 0.42,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 180,
        size: 6 + Math.random() * 8,
        rotation: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 12,
        color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
      }
    })

    const durationMs = 2200
    let rafId = 0
    let startTime: number | null = null
    let lastTime: number | null = null

    const frame = (now: number) => {
      if (startTime === null) startTime = now
      if (lastTime === null) lastTime = now
      const elapsed = now - startTime
      const delta = Math.min(0.05, (now - lastTime) / 1000)
      lastTime = now

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)

      const fade = Math.max(0, 1 - elapsed / durationMs)
      for (const particle of particles) {
        particle.vy += 900 * delta
        particle.vx *= 1 - 1.5 * delta
        particle.x += particle.vx * delta
        particle.y += particle.vy * delta
        particle.rotation += particle.spin * delta

        ctx.save()
        ctx.globalAlpha = Math.min(1, fade * 1.4)
        ctx.translate(particle.x, particle.y)
        ctx.rotate(particle.rotation)
        ctx.fillStyle = particle.color
        ctx.fillRect(-particle.size / 2, -particle.size / 3, particle.size, particle.size * 0.66)
        ctx.restore()
      }

      if (elapsed < durationMs) {
        rafId = requestAnimationFrame(frame)
      } else {
        ctx.clearRect(0, 0, width, height)
      }
    }

    rafId = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(rafId)
  }, [])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  )
}

function RemoveWinnerDialog({
  winner,
  prize,
  pending,
  error,
  onPrizeChange,
  onConfirm,
  onCancel,
}: {
  winner: RafflePoolEntry | null
  prize: string
  pending: boolean
  error: string | null
  onPrizeChange: (value: string) => void
  onConfirm: () => void
  onCancel: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const open = winner !== null
  const trimmedPrize = prize.trim()
  const prizeValid = trimmedPrize.length >= 1 && trimmedPrize.length <= MAX_PRIZE_LENGTH

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open && !dialog.open) {
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        if (!pending) onCancel()
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-border bg-card p-0 text-card-foreground backdrop:bg-foreground/40"
    >
      {winner ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (prizeValid && !pending) onConfirm()
          }}
          className="flex flex-col gap-4 p-5"
        >
          <div className="flex flex-col gap-1">
            <h2 id={titleId} className="text-lg font-semibold">
              Remove {winner.name}?
            </h2>
            <p className="text-sm text-muted-foreground">
              #{padGuestNo(winner.guest_no)} {winner.name} will be removed from the wheel and recorded as a
              winner.
            </p>
          </div>

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Prize
            <input
              value={prize}
              onChange={(event) => onPrizeChange(event.target.value)}
              maxLength={MAX_PRIZE_LENGTH}
              required
              placeholder="e.g. Grand prize"
              className="h-11 rounded-lg border border-input bg-background px-3 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>

          {error ? (
            <p
              role="alert"
              className="rounded-lg bg-[var(--stop-soft)] px-3 py-2 text-sm text-[var(--stop-text)]"
            >
              {error}
            </p>
          ) : trimmedPrize.length === 0 ? (
            <p
              role="alert"
              className="rounded-lg bg-[var(--stop-soft)] px-3 py-2 text-sm text-[var(--stop-text)]"
            >
              Prize is required.
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 px-4 text-base"
              disabled={pending}
              onClick={onCancel}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="h-11 px-4 text-base"
              disabled={pending || !prizeValid}
            >
              {pending ? 'Saving…' : 'Record winner'}
            </Button>
          </div>
        </form>
      ) : null}
    </dialog>
  )
}

export function RaffleWheelPage() {
  const queryClient = useQueryClient()
  const wheelRef = useRef<WheelCanvasHandle>(null)
  const revealRef = useRef<HTMLDivElement>(null)
  const [orderIds, setOrderIds] = useState<string[] | null>(null)
  const [panelOpen, setPanelOpen] = useState(true)
  const [search, setSearch] = useState('')
  const [prize, setPrize] = useState(DEFAULT_PRIZE)
  const [spinning, setSpinning] = useState(false)
  const [winner, setWinner] = useState<RafflePoolEntry | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmPrize, setConfirmPrize] = useState(DEFAULT_PRIZE)
  const [confirmPending, setConfirmPending] = useState(false)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [fullscreen, setFullscreen] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement),
  )

  const pool = useQuery({
    queryKey: RAFFLE_POOL_QUERY_KEY,
    queryFn: fetchRafflePool,
    refetchInterval: POOL_REFRESH_MS,
  })

  // Keep the operator's shuffle order across automatic refreshes: existing
  // ids stay in order, removed ids drop out, newcomers append at the end.
  const entries = useMemo(() => {
    const poolEntries = pool.data ?? EMPTY_ENTRIES
    if (orderIds === null) return poolEntries

    const byId = new Map(poolEntries.map((entry) => [entry.id, entry]))
    const ordered: RafflePoolEntry[] = []
    const seen = new Set<string>()

    for (const id of orderIds) {
      const entry = byId.get(id)
      if (!entry || seen.has(id)) continue
      ordered.push(entry)
      seen.add(id)
    }

    for (const entry of poolEntries) {
      if (seen.has(entry.id)) continue
      ordered.push(entry)
      seen.add(entry.id)
    }

    return ordered
  }, [orderIds, pool.data])

  const filteredEntries = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return entries
    return entries.filter(
      (entry) =>
        entry.name.toLowerCase().includes(query) ||
        String(entry.guest_no).includes(query) ||
        padGuestNo(entry.guest_no).includes(query),
    )
  }, [entries, search])

  const locked = winner !== null || confirmOpen

  const handleSpinStart = useCallback(() => {
    setSpinning(true)
    setPanelOpen(false)
  }, [])

  const handleWinner = useCallback((entry: RafflePoolEntry) => {
    setSpinning(false)
    setConfirmOpen(false)
    setConfirmError(null)
    setWinner(entry)
  }, [])

  const handleSpin = useCallback(() => {
    if (locked || spinning || entries.length < 2) return
    wheelRef.current?.spin()
  }, [entries.length, locked, spinning])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (!isSpaceKey(event)) return
      if (isInteractiveTarget(event.target)) return
      if (document.querySelector('dialog[open]')) return
      if (locked || spinning || entries.length < 2) return
      event.preventDefault()
      wheelRef.current?.spin()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [entries.length, locked, spinning])

  useEffect(() => {
    if (winner) revealRef.current?.focus()
  }, [winner])

  // If the pool empties mid-spin, the WheelCanvas unmounts and cancels its
  // animation callbacks, so clear the spin state during render instead of
  // leaving it stuck. The guard makes the re-render settle immediately.
  if (spinning && entries.length === 0) {
    setSpinning(false)
  }

  useEffect(() => {
    function handleFullscreenChange() {
      setFullscreen(Boolean(document.fullscreenElement))
    }

    document.addEventListener('fullscreenchange', handleFullscreenChange)
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange)
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {})
      }
    }
  }, [])

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        if (document.exitFullscreen) await document.exitFullscreen()
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen()
      } else {
        toast.error('Fullscreen is not supported in this browser.')
      }
    } catch {
      toast.error('Could not toggle fullscreen.')
    }
  }

  function handleShuffle() {
    if (spinning || locked) return
    const shuffled = shuffleEntries(entries)
    setOrderIds(shuffled.map((entry) => entry.id))
  }

  function keepWinner() {
    if (confirmPending) return
    setWinner(null)
    setConfirmOpen(false)
  }

  function openRemoveConfirm() {
    if (!winner) return
    setConfirmPrize(prize)
    setConfirmError(null)
    setConfirmOpen(true)
  }

  async function confirmRemoveWinner() {
    if (!winner || confirmPending) return

    const trimmed = confirmPrize.trim()
    if (trimmed.length < 1 || trimmed.length > MAX_PRIZE_LENGTH) {
      setConfirmError('Prize must be 1–120 characters.')
      return
    }

    setConfirmPending(true)
    setConfirmError(null)

    try {
      const { data, error } = await supabase.rpc('record_winner', {
        p_guest_id: winner.id,
        p_prize: trimmed,
      })

      if (error) {
        setConfirmError('Could not record the winner. Check the network and try again.')
        return
      }

      const result = data as AdminResult
      if (!result.ok) {
        setConfirmError(result.message)
        return
      }

      const removedId = winner.id
      toast.success('Winner recorded.')
      // Optimistically drop the recorded winner so they vanish from the wheel
      // immediately; the refetch confirms it against raffle_pool.
      queryClient.setQueryData<RafflePoolEntry[]>(RAFFLE_POOL_QUERY_KEY, (previous) =>
        previous ? previous.filter((entry) => entry.id !== removedId) : previous,
      )
      setOrderIds((previous) => (previous ? previous.filter((id) => id !== removedId) : previous))
      setConfirmOpen(false)
      setWinner(null)
      void queryClient.invalidateQueries({ queryKey: RAFFLE_POOL_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: ['winners'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard_snapshot'] })
    } catch {
      setConfirmError('Could not record the winner. Check the network and try again.')
    } finally {
      setConfirmPending(false)
    }
  }

  const hasData = pool.data !== undefined

  if (pool.isPending && !hasData) {
    return (
      <main className="flex h-svh w-full items-center justify-center bg-background p-6 text-sm text-muted-foreground">
        Loading raffle pool…
      </main>
    )
  }

  if (pool.isError && !hasData) {
    return (
      <main className="flex h-svh w-full flex-col items-center justify-center gap-3 bg-background p-6 text-center">
        <p className="text-base font-medium">Could not load the raffle pool.</p>
        <p className="text-sm text-muted-foreground">Check the network and try again.</p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button type="button" className="h-11 px-4 text-base" onClick={() => void pool.refetch()}>
            Try again
          </Button>
          <Link
            to="/admin/raffle"
            className="inline-flex h-11 items-center rounded-lg px-4 text-base font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            Back to Raffle
          </Link>
        </div>
      </main>
    )
  }

  return (
    <main className="relative h-svh w-full overflow-hidden bg-background text-foreground">
      <h1 className="sr-only">Spin the Wheel</h1>

      {entries.length > 0 ? (
        <WheelCanvas
          ref={wheelRef}
          entries={entries}
          locked={locked}
          onSpinStart={handleSpinStart}
          onWinner={handleWinner}
        />
      ) : null}

      {entries.length === 0 ? (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <div className="flex w-full max-w-md flex-col items-center gap-3 rounded-xl border border-border bg-card p-6 text-center">
            <p className="text-lg font-semibold">No eligible guests yet</p>
            <p className="text-sm text-muted-foreground">
              The raffle pool is empty. Check in guests at the entrance, then come back to spin.
            </p>
            <Link
              to="/admin/raffle"
              className="mt-1 inline-flex h-11 items-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
            >
              Back to Raffle Management
            </Link>
          </div>
        </div>
      ) : null}

      {entries.length > 0 && !winner ? (
        <div className="absolute right-4 top-4 z-20 flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9 text-muted-foreground hover:text-foreground"
            aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            onClick={() => void toggleFullscreen()}
          >
            {fullscreen ? (
              <Minimize2 className="size-4" aria-hidden />
            ) : (
              <Maximize2 className="size-4" aria-hidden />
            )}
          </Button>
          <Link
            to="/admin/raffle"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Back to Raffle
          </Link>
        </div>
      ) : null}

      {!panelOpen && !spinning && !winner && entries.length > 0 ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute left-4 top-4 z-30 size-9 text-muted-foreground opacity-40 hover:opacity-100"
          aria-label="Show names panel"
          title="Show names"
          onClick={() => setPanelOpen(true)}
        >
          <List className="size-5" aria-hidden />
        </Button>
      ) : null}

      {panelOpen && entries.length > 0 ? (
        <aside className="absolute inset-x-4 bottom-4 z-30 flex max-h-[65svh] flex-col gap-3 overflow-hidden rounded-xl border border-border bg-card p-4 text-card-foreground shadow-xl sm:inset-x-auto sm:top-4 sm:w-[320px] sm:max-h-none">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="text-base font-semibold">Raffle pool</h2>
              <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                {entries.length.toLocaleString()} eligible
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Refresh pool"
              title="Refresh pool"
              disabled={pool.isFetching}
              onClick={() => void pool.refetch()}
              className="shrink-0 text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className={cn('size-4', pool.isFetching && 'animate-spin')} aria-hidden />
            </Button>
          </div>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search names"
              aria-label="Search names"
              className="h-9 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {filteredEntries.length === 0 ? (
              <li className="px-3 py-4 text-center text-sm text-muted-foreground">No names match.</li>
            ) : (
              filteredEntries.map((entry) => (
                <li key={entry.id} className="flex items-baseline gap-2 px-2.5 py-1.5 text-sm">
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {padGuestNo(entry.guest_no)}
                  </span>
                  <span className="min-w-0 break-words">{entry.name}</span>
                </li>
              ))
            )}
          </ul>

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Prize
            <input
              value={prize}
              onChange={(event) => setPrize(event.target.value)}
              maxLength={MAX_PRIZE_LENGTH}
              placeholder="e.g. Grand prize"
              className="h-10 rounded-lg border border-input bg-background px-3 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>

          {entries.length < 2 ? (
            <p className="text-xs text-muted-foreground">At least 2 names are needed to spin.</p>
          ) : null}

          <div className="flex flex-col gap-2">
            <Button
              type="button"
              className="h-11 w-full text-base"
              disabled={spinning || locked || entries.length < 2}
              title={entries.length < 2 ? 'At least 2 names are needed to spin.' : undefined}
              onClick={handleSpin}
            >
              {spinning ? 'Spinning…' : 'Spin (Space)'}
            </Button>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-10 flex-1 px-3 text-sm"
                disabled={spinning || locked}
                onClick={handleShuffle}
              >
                <Shuffle className="size-4" aria-hidden />
                Shuffle
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-10 flex-1 px-3 text-sm text-muted-foreground hover:text-foreground"
                onClick={() => setPanelOpen(false)}
              >
                Hide panel
              </Button>
            </div>
          </div>
        </aside>
      ) : null}

      {entries.length >= 2 && !panelOpen && !spinning && !winner ? (
        <p className="pointer-events-none absolute bottom-4 left-1/2 z-10 -translate-x-1/2 text-xs font-medium text-muted-foreground">
          Press Space or click the wheel to spin
        </p>
      ) : null}

      {winner ? (
        <div
          ref={revealRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="raffle-winner-name"
          tabIndex={-1}
          className="fixed inset-0 z-40 flex items-center justify-center overflow-hidden bg-background/95 p-6 text-center outline-none"
        >
          <ConfettiBurst />
          <div className="animate-in fade-in zoom-in-95 relative z-10 flex max-w-4xl flex-col items-center gap-5 duration-500">
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-muted-foreground">
              Winner
            </p>
            <div className="flex flex-col items-center gap-2">
              <span className="rounded-full border border-border bg-muted px-3 py-1 font-mono text-base font-semibold text-foreground">
                #{padGuestNo(winner.guest_no)}
              </span>
              <p
                id="raffle-winner-name"
                className="break-words text-5xl font-bold leading-tight tracking-tight sm:text-7xl lg:text-8xl"
              >
                {winner.name}
              </p>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
              <Button
                type="button"
                variant="outline"
                className="h-12 min-w-36 px-6 text-base"
                disabled={confirmPending}
                onClick={keepWinner}
              >
                Keep name
              </Button>
              <Button
                type="button"
                className="h-12 min-w-36 px-6 text-base"
                disabled={confirmPending}
                onClick={openRemoveConfirm}
              >
                Remove name
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <RemoveWinnerDialog
        winner={confirmOpen ? winner : null}
        prize={confirmPrize}
        pending={confirmPending}
        error={confirmError}
        onPrizeChange={setConfirmPrize}
        onConfirm={() => void confirmRemoveWinner()}
        onCancel={() => {
          if (!confirmPending) {
            setConfirmOpen(false)
            setConfirmError(null)
          }
        }}
      />
    </main>
  )
}
