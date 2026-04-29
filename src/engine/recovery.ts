import { getStuckRuns, updateRunStatus } from '#/db/queries/runs'

// ---------------------------------------------------------------------------
// Crash recovery — handle runs that were in-flight when the process died
// ---------------------------------------------------------------------------

/**
 * Recover from a previous crash by failing any runs still marked as 'running'.
 *
 * On startup, any run with status 'running' was in-flight when the process
 * died unexpectedly. We mark them as 'failed' so they don't sit in limbo.
 *
 * Must be called before the scheduler and worker start.
 */
export function recoverStuckRuns(): void {
  const stuck = getStuckRuns()

  if (stuck.length === 0) return

  console.log(`[engine] Recovering ${stuck.length} stuck run(s)...`)

  for (const run of stuck) {
    updateRunStatus(run.id, 'failed', {
      error: 'Process restarted during execution',
    })
  }

  console.log(`[engine] Crash recovery complete — ${stuck.length} run(s) marked as failed`)
}
