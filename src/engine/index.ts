import { startWorker, stopWorker, isWorkerRunning } from './worker'
import { recoverStuckRuns } from './recovery'
import { initScheduler, stopScheduler } from './scheduler'

// ---------------------------------------------------------------------------
// Engine lifecycle — crash recovery → scheduler → worker
// ---------------------------------------------------------------------------

let started = false

/**
 * Start the job engine. Idempotent — safe to call multiple times.
 *
 * Startup sequence:
 * 1. Crash recovery — mark any stuck 'running' runs as failed
 * 2. Scheduler init — load all enabled scheduled jobs, create cron instances
 * 3. Worker start — begin polling loop for pending runs
 *
 * Should be called once on server startup.
 */
export function startEngine(): void {
  if (started) return
  started = true

  console.log('[engine] Starting job engine...')

  // 1. Handle stuck runs from a previous crash
  recoverStuckRuns()

  // 2. Load scheduled jobs and register cron instances
  initScheduler()

  // 3. Start the worker polling loop
  startWorker()
}

/**
 * Stop the job engine gracefully.
 *
 * Shutdown sequence:
 * 1. Stop scheduler — no new cron-triggered runs
 * 2. Stop worker — wait for in-flight runs to complete
 */
export async function stopEngine(): Promise<void> {
  if (!started) return

  console.log('[engine] Stopping job engine...')

  // 1. Stop all cron schedules first (no new runs)
  stopScheduler()

  // 2. Wait for in-flight runs to drain
  await stopWorker()

  started = false
  console.log('[engine] Job engine stopped')
}

/**
 * Check if the engine has been started.
 */
export function isEngineRunning(): boolean {
  return started && isWorkerRunning()
}
