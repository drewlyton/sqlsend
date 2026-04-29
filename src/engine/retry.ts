import { updateRunStatus } from '#/db/queries/runs'
import type { Run } from '#/db/queries/runs'
import type { Job } from '#/db/queries/jobs'

// ---------------------------------------------------------------------------
// Retry logic — exponential backoff for transient failures
// ---------------------------------------------------------------------------

/**
 * Check if a failed run is eligible for retry.
 *
 * A run can be retried if:
 * - The job has maxRetries > 0
 * - The run hasn't exhausted its retry attempts
 */
export function isRetryEligible(run: Run, job: Job): boolean {
  return job.maxRetries > 0 && run.attempts < job.maxRetries
}

/**
 * Calculate exponential backoff delay in milliseconds.
 *
 * Formula: min(30s * 2^attempts, 15min)
 * Sequence: 30s, 60s, 2min, 4min, 8min, 15min, 15min...
 */
export function calculateBackoffMs(attempts: number): number {
  const BASE_DELAY_MS = 30_000 // 30 seconds
  const MAX_DELAY_MS = 15 * 60 * 1000 // 15 minutes

  const delay = BASE_DELAY_MS * Math.pow(2, attempts)
  return Math.min(delay, MAX_DELAY_MS)
}

/**
 * Queue a failed run for retry by setting it back to 'pending' with
 * an incremented attempt counter and a backoff timestamp.
 *
 * The worker's claimPendingRuns query respects nextRetryAt — it won't
 * claim this run until the backoff period has elapsed.
 */
export function queueRetry(runId: string, currentAttempts: number): void {
  const nextAttempts = currentAttempts + 1
  const backoffMs = calculateBackoffMs(currentAttempts)
  const nextRetryAt = new Date(Date.now() + backoffMs)

  console.log(
    `[retry] Run ${runId}: Queuing retry attempt ${nextAttempts} in ${Math.round(backoffMs / 1000)}s (at ${nextRetryAt.toISOString()})`,
  )

  updateRunStatus(runId, 'pending', {
    attempts: nextAttempts,
    nextRetryAt,
  })
}
