// ---------------------------------------------------------------------------
// Per-provider rate limiter — delay-based throttle
// ---------------------------------------------------------------------------

import type { ProviderType } from './types'

/**
 * Rate limit configurations per provider.
 * Expressed as max requests per second — the limiter converts this to
 * a minimum delay between calls.
 */
const RATE_LIMITS: Record<ProviderType, number> = {
  postmark: 40, // 40/sec → 25ms between calls
  knock: 20, // 20/sec → 50ms between calls
  loops: 10, // 10/sec → 100ms between calls
}

/**
 * A simple delay-based rate limiter.
 *
 * Tracks the last call timestamp and ensures at least `minDelayMs`
 * milliseconds pass between calls. This is intentionally simple —
 * no token bucket, no sliding window — because each run executes
 * sequentially within a single worker.
 */
export class RateLimiter {
  private minDelayMs: number
  private lastCallTime = 0

  constructor(maxPerSecond: number) {
    this.minDelayMs = Math.ceil(1000 / maxPerSecond)
  }

  /**
   * Wait until the rate limit allows the next call.
   * Returns immediately if enough time has passed.
   */
  async wait(): Promise<void> {
    const now = Date.now()
    const elapsed = now - this.lastCallTime
    const remaining = this.minDelayMs - elapsed

    if (remaining > 0) {
      await new Promise((resolve) => setTimeout(resolve, remaining))
    }

    this.lastCallTime = Date.now()
  }
}

/**
 * Create a rate limiter for a specific provider type.
 */
export function createRateLimiter(providerType: ProviderType): RateLimiter {
  const maxPerSecond = RATE_LIMITS[providerType]
  return new RateLimiter(maxPerSecond)
}
