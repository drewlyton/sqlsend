import { describe, it, expect } from 'vitest'
import { RateLimiter, createRateLimiter } from './rate-limiter'

describe('RateLimiter', () => {
  it('first call returns immediately', async () => {
    const limiter = new RateLimiter(20) // 50ms between calls
    const start = Date.now()

    await limiter.wait()

    const elapsed = Date.now() - start
    // First call should be near-instant (< 10ms)
    expect(elapsed).toBeLessThan(10)
  })

  it('enforces minimum delay between calls', async () => {
    const limiter = new RateLimiter(10) // 100ms between calls
    await limiter.wait() // First call — immediate

    const start = Date.now()
    await limiter.wait() // Second call — should wait ~100ms

    const elapsed = Date.now() - start
    // Should be at least 90ms (allowing some jitter)
    expect(elapsed).toBeGreaterThanOrEqual(80)
  })

  it('does not wait if enough time has passed', async () => {
    const limiter = new RateLimiter(100) // 10ms between calls
    await limiter.wait()

    // Wait longer than the interval
    await new Promise((resolve) => setTimeout(resolve, 50))

    const start = Date.now()
    await limiter.wait()
    const elapsed = Date.now() - start

    // Should be near-instant since we already waited
    expect(elapsed).toBeLessThan(10)
  })
})

describe('createRateLimiter', () => {
  it('creates a limiter for known provider types', () => {
    const knockLimiter = createRateLimiter('knock')
    expect(knockLimiter).toBeInstanceOf(RateLimiter)

    const postmarkLimiter = createRateLimiter('postmark')
    expect(postmarkLimiter).toBeInstanceOf(RateLimiter)

    const loopsLimiter = createRateLimiter('loops')
    expect(loopsLimiter).toBeInstanceOf(RateLimiter)
  })
})
