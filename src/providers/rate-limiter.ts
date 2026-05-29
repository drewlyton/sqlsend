// ---------------------------------------------------------------------------
// Per-provider concurrent rate limiter — token bucket + semaphore
// ---------------------------------------------------------------------------

import type { ProviderType } from './types'

/**
 * Rate limit and concurrency configurations per provider.
 *
 * - maxPerSecond: Maximum API calls allowed per second (token bucket refill rate).
 * - maxConcurrent: Maximum number of in-flight requests at any time.
 *
 * Concurrency overlaps network latency so we can actually saturate the
 * per-second rate limit instead of being bottlenecked by round-trip time.
 */
const RATE_LIMITS: Record<ProviderType, { maxPerSecond: number; maxConcurrent: number }> = {
  postmark: { maxPerSecond: 40, maxConcurrent: 5 },
  knock: { maxPerSecond: 20, maxConcurrent: 10 },
  loops: { maxPerSecond: 10, maxConcurrent: 5 },
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * A concurrent rate limiter using a token bucket for rate limiting
 * and a semaphore for concurrency control.
 *
 * Usage:
 *   await limiter.acquire()   // wait for a token + concurrency slot
 *   try { await doWork() }
 *   finally { limiter.release() }  // return the concurrency slot
 */
export class ConcurrentRateLimiter {
  private maxPerSecond: number
  private maxConcurrent: number
  private inFlight = 0
  private tokens: number
  private lastRefillTime: number
  private waitQueue: Array<() => void> = []

  constructor(maxPerSecond: number, maxConcurrent: number) {
    this.maxPerSecond = maxPerSecond
    this.maxConcurrent = maxConcurrent
    this.tokens = maxPerSecond // start with a full bucket
    this.lastRefillTime = Date.now()
  }

  /** Refill tokens based on elapsed time since last refill. */
  private refillTokens(): void {
    const now = Date.now()
    const elapsedSec = (now - this.lastRefillTime) / 1000
    const newTokens = elapsedSec * this.maxPerSecond
    this.tokens = Math.min(this.maxPerSecond, this.tokens + newTokens)
    this.lastRefillTime = now
  }

  /**
   * Acquire a rate-limit token and a concurrency slot.
   * Resolves when both are available. Must be paired with `release()`.
   */
  async acquire(): Promise<void> {
    // 1. Wait for a concurrency slot
    while (this.inFlight >= this.maxConcurrent) {
      await new Promise<void>((resolve) => {
        this.waitQueue.push(resolve)
      })
    }

    // 2. Wait for a rate-limit token
    this.refillTokens()
    while (this.tokens < 1) {
      // Calculate how long until we get a token
      const waitMs = ((1 - this.tokens) / this.maxPerSecond) * 1000
      await sleep(Math.max(1, Math.ceil(waitMs)))
      this.refillTokens()
    }

    this.tokens -= 1
    this.inFlight += 1
  }

  /**
   * Release the concurrency slot. Call this in a `finally` block
   * after `acquire()`.
   */
  release(): void {
    this.inFlight -= 1
    // Wake up the next waiter, if any
    const next = this.waitQueue.shift()
    if (next) next()
  }
}

/**
 * Create a concurrent rate limiter for a specific provider type.
 */
export function createRateLimiter(providerType: ProviderType): ConcurrentRateLimiter {
  const config = RATE_LIMITS[providerType]
  return new ConcurrentRateLimiter(config.maxPerSecond, config.maxConcurrent)
}
