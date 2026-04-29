import { claimPendingRuns } from '#/db/queries/runs'
import { executeRun } from './runner'

// ---------------------------------------------------------------------------
// Worker loop — polls for pending runs and executes them
// ---------------------------------------------------------------------------

/** Default polling interval in milliseconds. */
const POLL_INTERVAL_MS = 2_000

/** Default max concurrent runs. */
const DEFAULT_CONCURRENCY = 3

/** Set of currently in-flight run IDs. */
const inFlightRuns = new Set<string>()

/** Timer handle for the polling interval. */
let pollTimer: ReturnType<typeof setInterval> | null = null

/** Whether the worker has been stopped (for graceful shutdown). */
let stopping = false

/**
 * Start the worker polling loop.
 * Claims pending runs from the DB and executes them concurrently
 * up to the concurrency limit.
 */
export function startWorker(
  concurrency = DEFAULT_CONCURRENCY,
  intervalMs = POLL_INTERVAL_MS,
): void {
  if (pollTimer !== null) return // Already running
  stopping = false

  console.log(
    `[engine] Worker started (concurrency=${concurrency}, interval=${intervalMs}ms)`,
  )

  pollTimer = setInterval(() => {
    void pollOnce(concurrency)
  }, intervalMs)

  // Run once immediately so we don't wait for the first interval
  void pollOnce(concurrency)
}

/**
 * Stop the worker loop. Waits for in-flight runs to drain.
 */
export async function stopWorker(): Promise<void> {
  stopping = true

  if (pollTimer !== null) {
    clearInterval(pollTimer)
    pollTimer = null
  }

  // Wait for in-flight runs to finish (up to 30s)
  const deadline = Date.now() + 30_000
  while (inFlightRuns.size > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500))
  }

  if (inFlightRuns.size > 0) {
    console.warn(
      `[engine] Worker stopped with ${inFlightRuns.size} runs still in-flight`,
    )
  } else {
    console.log('[engine] Worker stopped cleanly')
  }
}

/**
 * Single poll iteration: claim available runs and spawn them.
 */
async function pollOnce(concurrency: number): Promise<void> {
  if (stopping) return

  // How many slots are available?
  const available = concurrency - inFlightRuns.size
  if (available <= 0) return

  try {
    const claimed = claimPendingRuns(available)
    if (claimed.length === 0) return

    console.log(`[engine] Claimed ${claimed.length} run(s)`)

    for (const run of claimed) {
      inFlightRuns.add(run.id)

      // Fire-and-forget — the runner handles its own error handling
      executeRun(run)
        .catch((err) => {
          console.error(`[engine] Unhandled error in run ${run.id}:`, err)
        })
        .finally(() => {
          inFlightRuns.delete(run.id)
        })
    }
  } catch (err) {
    console.error('[engine] Error during poll:', err)
  }
}

/**
 * Check if the worker is currently running.
 */
export function isWorkerRunning(): boolean {
  return pollTimer !== null
}

/**
 * Get the count of currently in-flight runs.
 */
export function getInFlightCount(): number {
  return inFlightRuns.size
}
