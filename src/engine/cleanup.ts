import { unlinkSync, existsSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  getExpiredResultFiles,
  deleteResultFileRecord,
  getExpiredAudienceFiles,
  deleteAudienceFileRecord,
} from '#/db/queries/runs'
import { getRowsFilePath, getRunEventsPath } from '#/db/queries/files'

// ---------------------------------------------------------------------------
// Cleanup task — periodic deletion of old run result files
// ---------------------------------------------------------------------------

/** Default retention period in days (overridable via SQLSEND_RETENTION_DAYS). */
const DEFAULT_RETENTION_DAYS = 30

/** Number of most recent runs per job to preserve regardless of age. */
const KEEP_RECENT_PER_JOB = 5

/** Cleanup interval: every 6 hours. */
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000

/** Handle for the periodic cleanup timer. */
let cleanupTimer: ReturnType<typeof setInterval> | null = null

/**
 * Run a single cleanup pass: delete old run result files and their
 * database records.
 *
 * Rules:
 * - Files older than SQLSEND_RETENTION_DAYS are eligible for deletion
 * - The most recent 5 runs per job are always preserved
 * - Runs still in progress (pending/running) are never touched
 */
export function runCleanup(): void {
  const retentionDays = parseInt(
    process.env.SQLSEND_RETENTION_DAYS ?? String(DEFAULT_RETENTION_DAYS),
    10,
  )

  console.log(
    `[cleanup] Starting cleanup (retention=${retentionDays}d, keep=${KEEP_RECENT_PER_JOB}/job)`,
  )

  const expired = getExpiredResultFiles(retentionDays, KEEP_RECENT_PER_JOB)
  const expiredAudience = getExpiredAudienceFiles(retentionDays, KEEP_RECENT_PER_JOB)

  if (expired.length === 0 && expiredAudience.length === 0) {
    console.log('[cleanup] No expired files to clean up')
    return
  }

  let deletedCount = 0
  let freedBytes = 0

  // Clean up expired result files
  for (const file of expired) {
    try {
      if (existsSync(file.filePath)) {
        unlinkSync(file.filePath)
      }

      deleteResultFileRecord(file.runId)

      deletedCount++
      freedBytes += file.sizeBytes
    } catch (err) {
      console.error(
        `[cleanup] Failed to clean up run result ${file.runId}:`,
        err instanceof Error ? err.message : err,
      )
    }
  }

  // Clean up expired audience files
  for (const file of expiredAudience) {
    try {
      if (existsSync(file.filePath)) {
        unlinkSync(file.filePath)
      }

      deleteAudienceFileRecord(file.runId)

      deletedCount++
      freedBytes += file.sizeBytes
    } catch (err) {
      console.error(
        `[cleanup] Failed to clean up audience file ${file.runId}:`,
        err instanceof Error ? err.message : err,
      )
    }
  }

  // Clean up rows.ndjson files and try to remove empty run directories
  const cleanedRunIds = new Set([
    ...expired.map((f) => f.runId),
    ...expiredAudience.map((f) => f.runId),
  ])
  for (const runId of cleanedRunIds) {
    // Delete the rows file and events file (no DB records — paths are deterministic)
    for (const getPath of [getRowsFilePath, getRunEventsPath]) {
      try {
        const filePath = getPath(runId)
        if (existsSync(filePath)) {
          unlinkSync(filePath)
          deletedCount++
        }
      } catch {
        // Ignore — file might not exist
      }
    }

    // Try to remove the parent directory (run directory) if now empty
    const anyFile = expired.find((f) => f.runId === runId) ?? expiredAudience.find((f) => f.runId === runId)
    if (anyFile) {
      try {
        rmSync(dirname(anyFile.filePath), { recursive: false })
      } catch {
        // Directory not empty or doesn't exist — fine
      }
    }
  }

  const freedMB = (freedBytes / (1024 * 1024)).toFixed(1)
  console.log(
    `[cleanup] Cleaned up ${deletedCount} file(s) (${freedMB} MB)`,
  )
}

/**
 * Start the periodic cleanup task.
 * Runs immediately on startup and then every 6 hours.
 */
export function startCleanupTask(): void {
  if (cleanupTimer !== null) return

  // Run once immediately
  try {
    runCleanup()
  } catch (err) {
    console.error('[cleanup] Error during initial cleanup:', err)
  }

  // Schedule periodic cleanup
  cleanupTimer = setInterval(() => {
    try {
      runCleanup()
    } catch (err) {
      console.error('[cleanup] Error during periodic cleanup:', err)
    }
  }, CLEANUP_INTERVAL_MS)

  console.log('[engine] Cleanup task started (every 6 hours)')
}

/**
 * Stop the periodic cleanup task.
 */
export function stopCleanupTask(): void {
  if (cleanupTimer !== null) {
    clearInterval(cleanupTimer)
    cleanupTimer = null
  }
}
