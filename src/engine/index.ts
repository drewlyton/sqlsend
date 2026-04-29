import { startWorker, stopWorker, isWorkerRunning } from './worker'

// ---------------------------------------------------------------------------
// Engine lifecycle — start/stop the background worker
// ---------------------------------------------------------------------------

let started = false

/**
 * Start the job engine. Idempotent — safe to call multiple times.
 *
 * Starts the worker polling loop that claims and executes pending runs.
 * Should be called once on server startup.
 */
export function startEngine(): void {
  if (started) return
  started = true

  console.log('[engine] Starting job engine...')
  startWorker()
}

/**
 * Stop the job engine gracefully. Waits for in-flight runs to complete.
 */
export async function stopEngine(): Promise<void> {
  if (!started) return

  console.log('[engine] Stopping job engine...')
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
