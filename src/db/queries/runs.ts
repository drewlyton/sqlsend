import { eq, and, desc, sql } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { db } from '../index'
import { runs, runResultFiles, jobs, type RunSelect } from '../schema'
import type * as schema from '../schema'
import {
  getRunResultsPath,
  countResultLines,
  getFileSize,
  readResultsPage,
  type RowResult,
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
  startedAt: Date | null
  completedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

/** Run with joined job metadata for the detail page. */
export type RunDetails = Run & {
  jobName: string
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
      database.run(
        sql`UPDATE ${runs}
            SET status = 'running',
                started_at = ${now.getTime()},
                updated_at = ${now.getTime()}
            WHERE id IN (
              SELECT id FROM ${runs}
              WHERE status = 'pending'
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
          startedAt: runs.startedAt,
          completedAt: runs.completedAt,
          createdAt: runs.createdAt,
          updatedAt: runs.updatedAt,
          jobName: jobs.name,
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
     */
    readRunResults(
      runId: string,
      offset = 0,
      limit = 50,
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
      const total = fileRow[0]!.rowCount
      const results = readResultsPage(filePath, offset, limit)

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
