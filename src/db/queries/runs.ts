import { eq, and, desc, sql } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { db } from '../index'
import { runs, runResultFiles, runAudienceFiles, jobs, type RunSelect } from '../schema'
import type * as schema from '../schema'
import {
  getRunResultsPath,
  getAudienceCsvPath,
  countResultLines,
  getFileSize,
  readResultsPage,
  type RowResult,
  type RowStatusFilter,
} from './files'

// ---------------------------------------------------------------------------
// Domain types
// ---------------------------------------------------------------------------

export type RunStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled'
export type RunTrigger = 'manual' | 'scheduled'

/** Domain type for a run with typed fields. */
export type Run = {
  id: string
  jobId: string
  status: RunStatus
  trigger: RunTrigger
  rowCount: number | null
  sendAttempted: number
  sendSucceeded: number
  sendFailed: number
  error: string | null
  attempts: number
  nextRetryAt: Date | null
  startedAt: Date | null
  completedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

/** Run with joined job metadata for the detail page. */
export type RunDetails = Run & {
  jobName: string
  maxRetries: number
}

/** Input for creating a new run. */
export type RunInsertInput = {
  jobId: string
  trigger: RunTrigger
}

/** Stats to attach when updating run status. */
export type RunStats = {
  rowCount?: number
  sendAttempted?: number
  sendSucceeded?: number
  sendFailed?: number
  error?: string
  attempts?: number
  nextRetryAt?: Date | null
}

// ---------------------------------------------------------------------------
// Row → domain mapping
// ---------------------------------------------------------------------------

function toRun(row: RunSelect): Run {
  return {
    id: row.id,
    jobId: row.jobId,
    status: row.status as RunStatus,
    trigger: row.trigger as RunTrigger,
    rowCount: row.rowCount,
    sendAttempted: row.sendAttempted,
    sendSucceeded: row.sendSucceeded,
    sendFailed: row.sendFailed,
    error: row.error,
    attempts: row.attempts,
    nextRetryAt: row.nextRetryAt,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

// ---------------------------------------------------------------------------
// Query factory — accepts a db instance for testability
// ---------------------------------------------------------------------------

type DB = BetterSQLite3Database<typeof schema>

export function createRunQueries(database: DB) {
  return {
    /**
     * Get all runs with status 'running'. Used by crash recovery on startup
     * to detect runs that were in-flight when the process died.
     */
    getStuckRuns(): Run[] {
      const rows = database
        .select()
        .from(runs)
        .where(eq(runs.status, 'running'))
        .all()

      return rows.map(toRun)
    },

    /**
     * Insert a new run with status 'pending'. Returns the created Run.
     */
    insertRun(input: RunInsertInput): Run {
      const now = new Date()
      const rows = database
        .insert(runs)
        .values({
          id: crypto.randomUUID(),
          jobId: input.jobId,
          status: 'pending',
          trigger: input.trigger,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .all()

      return toRun(rows[0]!)
    },

    /**
     * Atomically claim up to `limit` pending runs by setting their status
     * to 'running' and startedAt to now. Returns the claimed runs.
     *
     * Uses a subquery pattern for atomic claim in SQLite.
     */
    claimPendingRuns(limit: number): Run[] {
      const now = new Date()

      // Step 1: Atomically claim pending runs via raw SQL.
      // We avoid RETURNING * here because raw SQL returns snake_case
      // column names, bypassing Drizzle's camelCase mapping.
      // Respects nextRetryAt: skips runs still in backoff.
      database.run(
        sql`UPDATE ${runs}
            SET status = 'running',
                started_at = ${now.getTime()},
                updated_at = ${now.getTime()}
            WHERE id IN (
              SELECT id FROM ${runs}
              WHERE status = 'pending'
                AND (next_retry_at IS NULL OR next_retry_at <= ${now.getTime()})
              ORDER BY created_at ASC
              LIMIT ${limit}
            )`,
      )

      // Step 2: Read back via Drizzle ORM for proper column mapping.
      // Safe because better-sqlite3 is synchronous / single-threaded.
      const rows = database
        .select()
        .from(runs)
        .where(and(eq(runs.status, 'running'), eq(runs.startedAt, now)))
        .all()

      return rows.map(toRun)
    },

    /**
     * Update run status and optionally set stats counters.
     * Automatically sets completedAt for terminal statuses.
     */
    updateRunStatus(runId: string, status: RunStatus, stats?: RunStats): Run {
      const now = new Date()
      const set: Record<string, unknown> = {
        status,
        updatedAt: now,
      }

      // Set completedAt for terminal statuses
      if (status === 'completed' || status === 'failed' || status === 'cancelled') {
        set.completedAt = now
      }

      if (stats?.rowCount !== undefined) set.rowCount = stats.rowCount
      if (stats?.sendAttempted !== undefined) set.sendAttempted = stats.sendAttempted
      if (stats?.sendSucceeded !== undefined) set.sendSucceeded = stats.sendSucceeded
      if (stats?.sendFailed !== undefined) set.sendFailed = stats.sendFailed
      if (stats?.error !== undefined) set.error = stats.error
      if (stats?.attempts !== undefined) set.attempts = stats.attempts
      if (stats?.nextRetryAt !== undefined) set.nextRetryAt = stats.nextRetryAt

      const rows = database
        .update(runs)
        .set(set)
        .where(eq(runs.id, runId))
        .returning()
        .all()

      if (rows.length === 0) {
        throw new Error(`Run not found: ${runId}`)
      }

      return toRun(rows[0]!)
    },

    /**
     * Update only the send progress counters on a run (for real-time UI updates).
     */
    updateRunProgress(
      runId: string,
      stats: { sendAttempted: number; sendSucceeded: number; sendFailed: number },
    ): void {
      database
        .update(runs)
        .set({
          sendAttempted: stats.sendAttempted,
          sendSucceeded: stats.sendSucceeded,
          sendFailed: stats.sendFailed,
          updatedAt: new Date(),
        })
        .where(eq(runs.id, runId))
        .run()
    },

    /**
     * Get a single run by ID. Returns null if not found.
     */
    getRunById(runId: string): Run | null {
      const rows = database
        .select()
        .from(runs)
        .where(eq(runs.id, runId))
        .all()

      return rows.length > 0 ? toRun(rows[0]!) : null
    },

    /**
     * Get run details including the parent job name.
     * Returns null if the run doesn't exist.
     */
    getRunDetails(runId: string): RunDetails | null {
      const rows = database
        .select({
          id: runs.id,
          jobId: runs.jobId,
          status: runs.status,
          trigger: runs.trigger,
          rowCount: runs.rowCount,
          sendAttempted: runs.sendAttempted,
          sendSucceeded: runs.sendSucceeded,
          sendFailed: runs.sendFailed,
          error: runs.error,
          attempts: runs.attempts,
          nextRetryAt: runs.nextRetryAt,
          startedAt: runs.startedAt,
          completedAt: runs.completedAt,
          createdAt: runs.createdAt,
          updatedAt: runs.updatedAt,
          jobName: jobs.name,
          maxRetries: jobs.maxRetries,
        })
        .from(runs)
        .innerJoin(jobs, eq(runs.jobId, jobs.id))
        .where(eq(runs.id, runId))
        .all()

      if (rows.length === 0) return null

      const row = rows[0]!
      return {
        ...toRun(row as RunSelect),
        jobName: row.jobName,
        maxRetries: row.maxRetries,
      }
    },

    /**
     * List runs for a job, most recent first.
     */
    getRunsByJobId(jobId: string, limit = 50): Run[] {
      const rows = database
        .select()
        .from(runs)
        .where(eq(runs.jobId, jobId))
        .orderBy(desc(runs.createdAt))
        .limit(limit)
        .all()

      return rows.map(toRun)
    },

    /**
     * Read paginated row results from the NDJSON file for a run.
     * Optionally filters by status (sent/failed/skipped).
     */
    readRunResults(
      runId: string,
      offset = 0,
      limit = 50,
      statusFilter?: RowStatusFilter,
    ): { results: RowResult[]; total: number } {
      const fileRow = database
        .select()
        .from(runResultFiles)
        .where(eq(runResultFiles.runId, runId))
        .all()

      if (fileRow.length === 0) {
        return { results: [], total: 0 }
      }

      const filePath = fileRow[0]!.filePath
      const { results, filteredTotal } = readResultsPage(
        filePath,
        offset,
        limit,
        statusFilter,
      )

      // If no filter, use the stored total (faster). Otherwise use filteredTotal.
      const total = statusFilter ? filteredTotal : fileRow[0]!.rowCount

      return { results, total }
    },

    /**
     * Finalize run results: count lines, get file size, insert into
     * run_result_files table.
     */
    finalizeRunResults(runId: string): void {
      const filePath = getRunResultsPath(runId)
      const rowCount = countResultLines(filePath)
      const sizeBytes = getFileSize(filePath)

      database
        .insert(runResultFiles)
        .values({
          runId,
          filePath,
          rowCount,
          sizeBytes,
          createdAt: new Date(),
        })
        .run()
    },

    /**
     * Find run result files eligible for cleanup.
     *
     * Returns file records that are:
     * - Older than `retentionDays`
     * - NOT among the most recent `keepPerJob` runs for their job
     * - NOT for runs that are still pending or running
     */
    getExpiredResultFiles(
      retentionDays: number,
      keepPerJob: number,
    ): Array<{ runId: string; filePath: string; sizeBytes: number }> {
      const cutoff = new Date(
        Date.now() - retentionDays * 24 * 60 * 60 * 1000,
      )

      // Get all result files with their run + job info
      const allFiles = database
        .select({
          runId: runResultFiles.runId,
          filePath: runResultFiles.filePath,
          sizeBytes: runResultFiles.sizeBytes,
          createdAt: runResultFiles.createdAt,
          jobId: runs.jobId,
          runStatus: runs.status,
        })
        .from(runResultFiles)
        .innerJoin(runs, eq(runResultFiles.runId, runs.id))
        .all()

      // Group by jobId to find the most recent N per job
      const byJob = new Map<string, typeof allFiles>()
      for (const file of allFiles) {
        const group = byJob.get(file.jobId) ?? []
        group.push(file)
        byJob.set(file.jobId, group)
      }

      // Build set of run IDs to preserve (most recent N per job)
      const preserveIds = new Set<string>()
      for (const [, files] of byJob) {
        files.sort(
          (a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0),
        )
        for (let i = 0; i < Math.min(keepPerJob, files.length); i++) {
          preserveIds.add(files[i]!.runId)
        }
      }

      // Filter to expired files that aren't preserved or in-progress
      return allFiles.filter((file) => {
        // Don't delete files for in-progress runs
        if (file.runStatus === 'pending' || file.runStatus === 'running') {
          return false
        }
        // Preserve most recent N per job
        if (preserveIds.has(file.runId)) {
          return false
        }
        // Only delete if older than retention period
        const fileAge = file.createdAt?.getTime() ?? Date.now()
        return fileAge < cutoff.getTime()
      }).map((f) => ({
        runId: f.runId,
        filePath: f.filePath,
        sizeBytes: f.sizeBytes,
      }))
    },

    /**
     * Delete a run result file record from the database.
     */
    deleteResultFileRecord(runId: string): void {
      database
        .delete(runResultFiles)
        .where(eq(runResultFiles.runId, runId))
        .run()
    },

    /**
     * Get the file path for a run's result file. Returns null if no result file exists.
     */
    getRunResultFilePath(runId: string): string | null {
      const rows = database
        .select({ filePath: runResultFiles.filePath })
        .from(runResultFiles)
        .where(eq(runResultFiles.runId, runId))
        .all()

      return rows.length > 0 ? rows[0]!.filePath : null
    },

    // -----------------------------------------------------------------------
    // Audience file queries
    // -----------------------------------------------------------------------

    /**
     * Finalize audience CSV: count lines, get file size, insert into
     * run_audience_files table.
     */
    finalizeAudienceFile(runId: string): void {
      const filePath = getAudienceCsvPath(runId)
      const sizeBytes = getFileSize(filePath)

      // Row count = total lines minus the header row
      const totalLines = countResultLines(filePath)
      const rowCount = Math.max(0, totalLines - 1)

      database
        .insert(runAudienceFiles)
        .values({
          runId,
          filePath,
          rowCount,
          sizeBytes,
          createdAt: new Date(),
        })
        .run()
    },

    /**
     * Get the file path for a run's audience CSV. Returns null if no audience file exists.
     */
    getAudienceFilePath(runId: string): string | null {
      const rows = database
        .select({ filePath: runAudienceFiles.filePath })
        .from(runAudienceFiles)
        .where(eq(runAudienceFiles.runId, runId))
        .all()

      return rows.length > 0 ? rows[0]!.filePath : null
    },

    /**
     * Check if a run has an audience file.
     */
    hasAudienceFile(runId: string): boolean {
      const rows = database
        .select({ runId: runAudienceFiles.runId })
        .from(runAudienceFiles)
        .where(eq(runAudienceFiles.runId, runId))
        .all()

      return rows.length > 0
    },

    /**
     * Delete an audience file record from the database.
     */
    deleteAudienceFileRecord(runId: string): void {
      database
        .delete(runAudienceFiles)
        .where(eq(runAudienceFiles.runId, runId))
        .run()
    },

    /**
     * Find audience files eligible for cleanup (mirrors getExpiredResultFiles logic).
     */
    getExpiredAudienceFiles(
      retentionDays: number,
      keepPerJob: number,
    ): Array<{ runId: string; filePath: string; sizeBytes: number }> {
      const cutoff = new Date(
        Date.now() - retentionDays * 24 * 60 * 60 * 1000,
      )

      const allFiles = database
        .select({
          runId: runAudienceFiles.runId,
          filePath: runAudienceFiles.filePath,
          sizeBytes: runAudienceFiles.sizeBytes,
          createdAt: runAudienceFiles.createdAt,
          jobId: runs.jobId,
          runStatus: runs.status,
        })
        .from(runAudienceFiles)
        .innerJoin(runs, eq(runAudienceFiles.runId, runs.id))
        .all()

      // Group by jobId to find the most recent N per job
      const byJob = new Map<string, typeof allFiles>()
      for (const file of allFiles) {
        const group = byJob.get(file.jobId) ?? []
        group.push(file)
        byJob.set(file.jobId, group)
      }

      // Build set of run IDs to preserve (most recent N per job)
      const preserveIds = new Set<string>()
      for (const [, files] of byJob) {
        files.sort(
          (a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0),
        )
        for (let i = 0; i < Math.min(keepPerJob, files.length); i++) {
          preserveIds.add(files[i]!.runId)
        }
      }

      return allFiles.filter((file) => {
        if (file.runStatus === 'pending' || file.runStatus === 'running') {
          return false
        }
        if (preserveIds.has(file.runId)) {
          return false
        }
        const fileAge = file.createdAt?.getTime() ?? Date.now()
        return fileAge < cutoff.getTime()
      }).map((f) => ({
        runId: f.runId,
        filePath: f.filePath,
        sizeBytes: f.sizeBytes,
      }))
    },
  }
}

// ---------------------------------------------------------------------------
// Pre-bound instances using the default app db
// ---------------------------------------------------------------------------

const queries = createRunQueries(db)

export const getStuckRuns = queries.getStuckRuns
export const insertRun = queries.insertRun
export const claimPendingRuns = queries.claimPendingRuns
export const updateRunStatus = queries.updateRunStatus
export const updateRunProgress = queries.updateRunProgress
export const getRunById = queries.getRunById
export const getRunDetails = queries.getRunDetails
export const getRunsByJobId = queries.getRunsByJobId
export const readRunResults = queries.readRunResults
export const finalizeRunResults = queries.finalizeRunResults
export const getExpiredResultFiles = queries.getExpiredResultFiles
export const deleteResultFileRecord = queries.deleteResultFileRecord
export const getRunResultFilePath = queries.getRunResultFilePath
export const finalizeAudienceFile = queries.finalizeAudienceFile
export const getAudienceFilePath = queries.getAudienceFilePath
export const hasAudienceFile = queries.hasAudienceFile
export const deleteAudienceFileRecord = queries.deleteAudienceFileRecord
export const getExpiredAudienceFiles = queries.getExpiredAudienceFiles
