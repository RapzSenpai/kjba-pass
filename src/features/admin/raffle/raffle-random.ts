/**
 * Uniform random integer in [0, maxExclusive) using rejection sampling so
 * the modulo bias of a raw 32-bit value is eliminated.
 */
export function unbiasedRandomIndex(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new RangeError('maxExclusive must be a positive integer')
  }

  const range = 0x1_0000_0000
  const limit = Math.floor(range / maxExclusive) * maxExclusive
  const buffer = new Uint32Array(1)

  for (;;) {
    crypto.getRandomValues(buffer)
    const value = buffer[0]
    if (value < limit) return value % maxExclusive
  }
}
