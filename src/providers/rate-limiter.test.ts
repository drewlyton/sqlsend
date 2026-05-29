import { describe, it, expect } from 'vitest'
import { ConcurrentRateLimiter, createRateLimiter } from './rate-limiter'

describe('ConcurrentRateLimiter', () => {
  it('first acquire returns immediately', async () => {
    const limiter = new ConcurrentRateLimiter(20, 5)
    const start = Date.now()

    await limiter.acquire()
    limiter.release()

    const elapsed = Date.now() - start
    expect(elapsed).toBeLessThan(10)
  })

  it('enforces rate limiting between sequential acquires', async () => {
    // 10 per second = 100ms between calls when tokens are exhausted
    const limiter = new ConcurrentRateLimiter(10, 1)

    // Exhaust the token bucket with rapid acquires
    for (let i = 0; i < 10; i++) {
      await limiter.acquire()
      limiter.release()
    }

    // Next acquire should wait for a token refill (~100ms)
    const start = Date.now()
    await limiter.acquire()
    limiter.release()
    const elapsed = Date.now() - start

    expect(elapsed).toBeGreaterThanOrEqual(50)
  })

  it('limits concurrency to maxConcurrent', async () => {
    const limiter = new ConcurrentRateLimiter(100, 2)
    let peakConcurrent = 0
    let currentConcurrent = 0

    const tasks = Array.from({ length: 5 }, async () => {
      await limiter.acquire()
      currentConcurrent++
      peakConcurrent = Math.max(peakConcurrent, currentConcurrent)
      // Simulate some async work
      await new Promise((resolve) => setTimeout(resolve, 50))
      currentConcurrent--
      limiter.release()
    })

    await Promise.all(tasks)

    // Peak concurrency should never exceed maxConcurrent
    expect(peakConcurrent).toBeLessThanOrEqual(2)
  })

  it('allows concurrent execution up to the limit', async () => {
    const limiter = new ConcurrentRateLimiter(100, 3)
    let peakConcurrent = 0
    let currentConcurrent = 0

    const tasks = Array.from({ length: 6 }, async () => {
      await limiter.acquire()
      currentConcurrent++
      peakConcurrent = Math.max(peakConcurrent, currentConcurrent)
      await new Promise((resolve) => setTimeout(resolve, 30))
      currentConcurrent--
      limiter.release()
    })

    await Promise.all(tasks)

    // Should reach the concurrency limit
    expect(peakConcurrent).toBe(3)
  })

  it('release wakes up waiting acquires', async () => {
    const limiter = new ConcurrentRateLimiter(100, 1)

    await limiter.acquire()

    // This acquire should block until release
    let resolved = false
    const pending = limiter.acquire().then(() => {
      resolved = true
    })

    // Give microtasks a chance to run
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(resolved).toBe(false)

    limiter.release() // Should wake up the pending acquire
    await pending
    expect(resolved).toBe(true)

    limiter.release()
  })
})

describe('createRateLimiter', () => {
  it('creates a limiter for known provider types', () => {
    const knockLimiter = createRateLimiter('knock')
    expect(knockLimiter).toBeInstanceOf(ConcurrentRateLimiter)

    const postmarkLimiter = createRateLimiter('postmark')
    expect(postmarkLimiter).toBeInstanceOf(ConcurrentRateLimiter)

    const loopsLimiter = createRateLimiter('loops')
    expect(loopsLimiter).toBeInstanceOf(ConcurrentRateLimiter)
  })
})
