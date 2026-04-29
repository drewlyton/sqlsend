import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import {
  getAllJobs,
  getJobById,
  insertJob,
  updateJob as updateJobInDb,
  deleteJob as deleteJobInDb,
  updateJobDryRunResult,
} from '#/db/queries/jobs'
import type { Job } from '#/db/queries/jobs'
import { dryRun } from '#/engine/dry-run'
import { syncSchedule, removeSchedule } from '#/engine/scheduler'
import type { DryRunResult } from '#/engine/types'
import type { ColumnSchema } from '#/connectors/types'
import type { TemplateVariable } from '#/providers/types'

// ---------------------------------------------------------------------------
// Serializable response types
// ---------------------------------------------------------------------------

/** JSON-safe primitive that TanStack Start can serialize over the wire. */
type JsonValue = string | number | boolean | null | undefined

/** Wire-safe version of DryRunResult (no `unknown` values). */
export type SerializableDryRunResult = {
  valid: boolean
  queryColumns: ColumnSchema[]
  requiredVariables: TemplateVariable[]
  missingVariables: string[]
  unmappedColumns: string[]
  sampleRows: Record<string, JsonValue>[]
  rowCount: number
  error?: string
}

/** Wire-safe Job with serializable dry-run result. */
export type SerializableJob = Omit<Job, 'lastDryRunResult'> & {
  lastDryRunResult: SerializableDryRunResult | null
}

/** Job with dry-run result attached for the create/update response. */
export type SerializableJobWithDryRun = SerializableJob & {
  dryRunResult: SerializableDryRunResult
}

function toSerializableDryRun(r: DryRunResult): SerializableDryRunResult {
  return {
    ...r,
    sampleRows: r.sampleRows as Record<string, JsonValue>[],
  }
}

function toSerializableJob(job: Job): SerializableJob {
  return {
    ...job,
    lastDryRunResult: job.lastDryRunResult
      ? toSerializableDryRun(job.lastDryRunResult)
      : null,
  }
}

// ---------------------------------------------------------------------------
// Validation schemas
// ---------------------------------------------------------------------------

const CreateJobSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  connectionId: z.string().min(1, 'Connection is required'),
  providerId: z.string().min(1, 'Provider is required'),
  sql: z.string().min(1, 'SQL query is required'),
  templateId: z.string().min(1, 'Template ID is required'),
  columnMapping: z.record(z.string(), z.string()),
  requiredVariables: z.array(z.string()),
  schedule: z.string().nullable().optional(),
  maxRows: z.number().int().positive().optional(),
  maxRetries: z.number().int().min(0).optional(),
  timeoutSeconds: z.number().int().positive().optional(),
})

const UpdateJobSchema = z.object({
  id: z.string().min(1, 'Job ID is required'),
  name: z.string().min(1).optional(),
  connectionId: z.string().min(1).optional(),
  providerId: z.string().min(1).optional(),
  sql: z.string().min(1).optional(),
  templateId: z.string().min(1).optional(),
  columnMapping: z.record(z.string(), z.string()).optional(),
  requiredVariables: z.array(z.string()).optional(),
  schedule: z.string().nullable().optional(),
  enabled: z.boolean().optional(),
  maxRows: z.number().int().positive().optional(),
  maxRetries: z.number().int().min(0).optional(),
  timeoutSeconds: z.number().int().positive().optional(),
})

// ---------------------------------------------------------------------------
// Server functions
// ---------------------------------------------------------------------------

/**
 * List all jobs.
 */
export const listJobs = createServerFn({ method: 'GET' }).handler(
  async (): Promise<SerializableJob[]> => {
    return getAllJobs().map(toSerializableJob)
  },
)

/**
 * Get a single job by ID. Throws 404 if not found.
 */
export const getJob = createServerFn({ method: 'GET' })
  .inputValidator((data: unknown) => {
    if (
      !data ||
      typeof data !== 'object' ||
      !('id' in data) ||
      typeof (data as { id: unknown }).id !== 'string'
    ) {
      throw new Error('id is required')
    }
    return { id: (data as { id: string }).id }
  })
  .handler(async ({ data }): Promise<SerializableJob> => {
    const job = getJobById(data.id)
    if (!job) {
      throw new Error('Job not found')
    }
    return toSerializableJob(job)
  })

/**
 * Create a new job. Persists to DB, runs dry-run validation,
 * and returns the job with the dry-run result.
 */
export const createJobFn = createServerFn({ method: 'POST' })
  .inputValidator(CreateJobSchema)
  .handler(async ({ data }): Promise<SerializableJobWithDryRun> => {
    const job = insertJob({
      name: data.name,
      connectionId: data.connectionId,
      providerId: data.providerId,
      sql: data.sql,
      templateId: data.templateId,
      columnMapping: data.columnMapping,
      requiredVariables: data.requiredVariables,
      schedule: data.schedule ?? null,
      maxRows: data.maxRows,
      maxRetries: data.maxRetries,
      timeoutSeconds: data.timeoutSeconds,
    })

    // Automatically run dry-run validation after creation
    const dryRunResult = await dryRun(job.id)
    const updatedJob = updateJobDryRunResult(job.id, dryRunResult)

    // If the job has a schedule, register it with the scheduler
    if (job.schedule) {
      syncSchedule(job.id)
    }

    return {
      ...toSerializableJob(updatedJob),
      dryRunResult: toSerializableDryRun(dryRunResult),
    }
  })

/**
 * Update an existing job. Accepts partial fields.
 * Re-runs dry-run validation after the update.
 */
export const updateJobFn = createServerFn({ method: 'POST' })
  .inputValidator(UpdateJobSchema)
  .handler(async ({ data }): Promise<SerializableJobWithDryRun> => {
    const existing = getJobById(data.id)
    if (!existing) {
      throw new Error('Job not found')
    }

    const { id, ...updateFields } = data
    updateJobInDb(id, updateFields)

    // Sync the cron schedule whenever a job is updated
    syncSchedule(id)

    // Re-run dry-run after changes (skip if only toggling enabled)
    const isToggleOnly =
      Object.keys(updateFields).length === 1 && 'enabled' in updateFields
    if (isToggleOnly) {
      const job = getJobById(id)
      if (!job) throw new Error('Job not found')
      return {
        ...toSerializableJob(job),
        dryRunResult: toSerializableDryRun(
          job.lastDryRunResult ?? {
            valid: false,
            queryColumns: [],
            requiredVariables: [],
            missingVariables: [],
            unmappedColumns: [],
            sampleRows: [],
            rowCount: 0,
            error: 'No dry-run result yet',
          },
        ),
      }
    }

    const dryRunResult = await dryRun(id)
    const finalJob = updateJobDryRunResult(id, dryRunResult)

    return {
      ...toSerializableJob(finalJob),
      dryRunResult: toSerializableDryRun(dryRunResult),
    }
  })

/**
 * Soft-delete a job.
 */
export const deleteJobFn = createServerFn({ method: 'POST' })
  .inputValidator((data: unknown) => {
    if (
      !data ||
      typeof data !== 'object' ||
      !('id' in data) ||
      typeof (data as { id: unknown }).id !== 'string'
    ) {
      throw new Error('id is required')
    }
    return { id: (data as { id: string }).id }
  })
  .handler(async ({ data }): Promise<void> => {
    deleteJobInDb(data.id)
    removeSchedule(data.id)
  })

/**
 * Re-run dry-run validation for an existing job. Updates the stored
 * result and returns it.
 */
export const dryRunJobFn = createServerFn({ method: 'POST' })
  .inputValidator((data: unknown) => {
    if (
      !data ||
      typeof data !== 'object' ||
      !('id' in data) ||
      typeof (data as { id: unknown }).id !== 'string'
    ) {
      throw new Error('id is required')
    }
    return { id: (data as { id: string }).id }
  })
  .handler(async ({ data }): Promise<SerializableDryRunResult> => {
    const job = getJobById(data.id)
    if (!job) {
      throw new Error('Job not found')
    }

    const result = await dryRun(data.id)
    updateJobDryRunResult(data.id, result)

    return toSerializableDryRun(result)
  })
