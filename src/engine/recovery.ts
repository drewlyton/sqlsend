import { getStuckRuns, updateRunStatus } from '#/db/queries/runs'
import { getJobById } from '#/db/queries/jobs'
import { isRetryEligible, queueRetry } from './retry'

// ---------------------------------------------------------------------------
// Crash recovery — handle runs that were in-flight when the process died
// ---------------------------------------------------------------------------

/**
 * Recover from a previous crash by failing any runs still marked as 'running'.
 *
 * On startup, any run with status 'running' was in-flight when the process
 * died unexpectedly. We mark them as 'failed', then check retry eligibility
 * and re-queue if the run has remaining attempts.
 *
 * Must be called before the scheduler and worker start.
 */
export function recoverStuckRuns(): void {
  const stuck = getStuckRuns()

  if (stuck.length === 0) return

  console.log(`[engine] Recovering ${stuck.length} stuck run(s)...`)

  let retried = 0

  for (const run of stuck) {
    // First mark as failed
    const failedRun = updateRunStatus(run.id, 'failed', {
      error: 'Process restarted during execution',
    })

    // Then check if this run can be retried
    const job = getJobById(run.jobId)
    if (job && isRetryEligible(failedRun, job)) {
      queueRetry(failedRun.id, failedRun.attempts)
      retried++
    }
  }

  const failedOnly = stuck.length - retried
  console.log(
    `[engine] Crash recovery complete — ${failedOnly} run(s) marked as failed, ${retried} run(s) queued for retry`,
  )
}
