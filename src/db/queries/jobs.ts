import { eq, isNull, isNotNull, and, desc } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { db } from '../index'
import { jobs, type JobSelect } from '../schema'
import type * as schema from '../schema'
import type { DryRunResult } from '#/engine/types'

// ---------------------------------------------------------------------------
// Domain types
// ---------------------------------------------------------------------------

/** Domain type for a job with parsed JSON fields. */
export type Job = {
  id: string
  name: string
  connectionId: string
  providerId: string
  sql: string
  templateId: string
  columnMapping: Record<string, string> // queryColumn → templateVariable
  requiredVariables: string[] // user-declared template variable names
  schedule: string | null
  enabled: boolean
  maxRetries: number
  maxRows: number
  timeoutSeconds: number
  lastDryRunResult: DryRunResult | null
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
}

/** Input for creating a new job. */
export type JobInsertInput = {
  name: string
  connectionId: string
  providerId: string
  sql: string
  templateId: string
  columnMapping: Record<string, string>
  requiredVariables: string[]
  schedule?: string | null
  enabled?: boolean
  maxRetries?: number
  maxRows?: number
  timeoutSeconds?: number
}

/** Input for updating an existing job (all fields optional). */
export type JobUpdateInput = Partial<JobInsertInput>

// ---------------------------------------------------------------------------
// Row → domain mapping
// ---------------------------------------------------------------------------

function toJob(row: JobSelect): Job {
  return {
    id: row.id,
    name: row.name,
    connectionId: row.connectionId,
    providerId: row.providerId,
    sql: row.sql,
    templateId: row.templateId,
    columnMapping: JSON.parse(row.columnMapping) as Record<string, string>,
    requiredVariables: JSON.parse(row.requiredVariables) as string[],
    schedule: row.schedule,
    enabled: row.enabled,
    maxRetries: row.maxRetries,
    maxRows: row.maxRows,
    timeoutSeconds: row.timeoutSeconds,
    lastDryRunResult: row.lastDryRunResult
      ? (JSON.parse(row.lastDryRunResult) as DryRunResult)
      : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  }
}

// ---------------------------------------------------------------------------
// Query factory — accepts a db instance for testability
// ---------------------------------------------------------------------------

type DB = BetterSQLite3Database<typeof schema>

export function createJobQueries(database: DB) {
  return {
    /**
     * Insert a new job. Generates a UUID, stringifies JSON fields,
     * and returns the created Job.
     */
    insertJob(input: JobInsertInput): Job {
      const now = new Date()
      const rows = database
        .insert(jobs)
        .values({
          id: crypto.randomUUID(),
          name: input.name,
          connectionId: input.connectionId,
          providerId: input.providerId,
          sql: input.sql,
          templateId: input.templateId,
          columnMapping: JSON.stringify(input.columnMapping),
          requiredVariables: JSON.stringify(input.requiredVariables),
          schedule: input.schedule ?? null,
          enabled: input.enabled ?? true,
          maxRetries: input.maxRetries ?? 3,
          maxRows: input.maxRows ?? 10000,
          timeoutSeconds: input.timeoutSeconds ?? 3600,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .all()

      return toJob(rows[0]!)
    },

    /**
     * Get a single job by ID. Returns null if not found or soft-deleted.
     */
    getJobById(id: string): Job | null {
      const rows = database
        .select()
        .from(jobs)
        .where(and(eq(jobs.id, id), isNull(jobs.deletedAt)))
        .all()

      return rows.length > 0 ? toJob(rows[0]!) : null
    },

    /**
     * List all non-deleted jobs, most recent first.
     */
    getAllJobs(): Job[] {
      const rows = database
        .select()
        .from(jobs)
        .where(isNull(jobs.deletedAt))
        .orderBy(desc(jobs.createdAt))
        .all()

      return rows.map(toJob)
    },

    /**
     * Update an existing job. Accepts partial fields.
     * Always bumps `updatedAt`. Throws if the job doesn't exist.
     */
    updateJob(id: string, input: JobUpdateInput): Job {
      const set: Record<string, unknown> = { updatedAt: new Date() }

      if (input.name !== undefined) set.name = input.name
      if (input.connectionId !== undefined) set.connectionId = input.connectionId
      if (input.providerId !== undefined) set.providerId = input.providerId
      if (input.sql !== undefined) set.sql = input.sql
      if (input.templateId !== undefined) set.templateId = input.templateId
      if (input.columnMapping !== undefined)
        set.columnMapping = JSON.stringify(input.columnMapping)
      if (input.requiredVariables !== undefined)
        set.requiredVariables = JSON.stringify(input.requiredVariables)
      if (input.schedule !== undefined) set.schedule = input.schedule
      if (input.enabled !== undefined) set.enabled = input.enabled
      if (input.maxRetries !== undefined) set.maxRetries = input.maxRetries
      if (input.maxRows !== undefined) set.maxRows = input.maxRows
      if (input.timeoutSeconds !== undefined) set.timeoutSeconds = input.timeoutSeconds

      const rows = database
        .update(jobs)
        .set(set)
        .where(eq(jobs.id, id))
        .returning()
        .all()

      if (rows.length === 0) {
        throw new Error(`Job not found: ${id}`)
      }

      return toJob(rows[0]!)
    },

    /**
     * Soft-delete a job by setting `deletedAt` to now and `enabled` to false.
     * Disabling ensures the scheduler removes the cron for this job.
     */
    deleteJob(id: string): void {
      database
        .update(jobs)
        .set({ deletedAt: new Date(), enabled: false, updatedAt: new Date() })
        .where(eq(jobs.id, id))
        .run()
    },

    /**
     * List all enabled, non-deleted jobs that have a cron schedule.
     * Used by the scheduler to initialize cron instances on startup.
     */
    getScheduledJobs(): Job[] {
      const rows = database
        .select()
        .from(jobs)
        .where(
          and(
            isNotNull(jobs.schedule),
            eq(jobs.enabled, true),
            isNull(jobs.deletedAt),
          ),
        )
        .all()

      return rows.map(toJob)
    },

    /**
     * Save a dry-run result to a job. Called after dryRun() completes.
     */
    updateJobDryRunResult(id: string, result: DryRunResult): Job {
      const rows = database
        .update(jobs)
        .set({
          lastDryRunResult: JSON.stringify(result),
          updatedAt: new Date(),
        })
        .where(eq(jobs.id, id))
        .returning()
        .all()

      if (rows.length === 0) {
        throw new Error(`Job not found: ${id}`)
      }

      return toJob(rows[0]!)
    },
  }
}

// ---------------------------------------------------------------------------
// Pre-bound instances using the default app db
// ---------------------------------------------------------------------------

const queries = createJobQueries(db)

export const insertJob = queries.insertJob
export const getJobById = queries.getJobById
export const getAllJobs = queries.getAllJobs
export const getScheduledJobs = queries.getScheduledJobs
export const updateJob = queries.updateJob
export const deleteJob = queries.deleteJob
export const updateJobDryRunResult = queries.updateJobDryRunResult
