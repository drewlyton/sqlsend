import { createServerFn } from '@tanstack/react-start'
import { existsSync } from 'node:fs'
import { z } from 'zod'
import { ZipFile } from 'yazl'
import { readFileSync } from 'node:fs'
import {
  insertRun,
  getRunById,
  getRunDetails,
  getRunsByJobId,
  readRunResults,
  updateRunStatus,
  getRunResultFilePath,
  getAudienceFilePath,
  hasAudienceFile,
} from '#/db/queries/runs'
import { getJobById } from '#/db/queries/jobs'
import type { Run, RunDetails } from '#/db/queries/runs'
import { readRunEvents } from '#/db/queries/files'
import type { RowResult, RowStatusFilter, RunEvent } from '#/db/queries/files'

// ---------------------------------------------------------------------------
// Serializable response types
// ---------------------------------------------------------------------------

/** Wire-safe Run with Date fields serialized as strings. */
export type SerializableRun = Omit<
  Run,
  'createdAt' | 'updatedAt' | 'startedAt' | 'completedAt' | 'nextRetryAt'
> & {
  createdAt: string
  updatedAt: string
  startedAt: string | null
  completedAt: string | null
  nextRetryAt: string | null
}

/** Wire-safe RunDetails with job name and retry config. */
export type SerializableRunDetails = SerializableRun & {
  jobName: string
  maxRetries: number
}

/** Paginated run results response. */
export type RunResultsResponse = {
  results: RowResult[]
  total: number
  offset: number
  limit: number
}

function toSerializableRun(run: Run): SerializableRun {
  return {
    ...run,
    createdAt: run.createdAt.toISOString(),
    updatedAt: run.updatedAt.toISOString(),
    startedAt: run.startedAt?.toISOString() ?? null,
    completedAt: run.completedAt?.toISOString() ?? null,
    nextRetryAt: run.nextRetryAt?.toISOString() ?? null,
  }
}

function toSerializableRunDetails(run: RunDetails): SerializableRunDetails {
  return {
    ...toSerializableRun(run),
    jobName: run.jobName,
    maxRetries: run.maxRetries,
  }
}

// ---------------------------------------------------------------------------
// Server functions
// ---------------------------------------------------------------------------

/**
 * Trigger a manual run for a job. Creates a pending run and returns it.
 * The worker loop will pick it up and execute it.
 */
export const triggerJobFn = createServerFn({ method: 'POST' })
  .inputValidator(z.object({ jobId: z.string().min(1, 'Job ID is required') }))
  .handler(async ({ data }): Promise<SerializableRun> => {
    const job = getJobById(data.jobId)
    if (!job) {
      throw new Error('Job not found')
    }

    const run = insertRun({ jobId: data.jobId, trigger: 'manual' })
    return toSerializableRun(run)
  })

/**
 * Get a single run with details (including job name).
 */
export const getRunFn = createServerFn({ method: 'GET' })
  .inputValidator((data: unknown) => {
    if (
      !data ||
      typeof data !== 'object' ||
      !('runId' in data) ||
      typeof (data as { runId: unknown }).runId !== 'string'
    ) {
      throw new Error('runId is required')
    }
    return { runId: (data as { runId: string }).runId }
  })
  .handler(async ({ data }): Promise<SerializableRunDetails> => {
    const run = getRunDetails(data.runId)
    if (!run) {
      throw new Error('Run not found')
    }
    return toSerializableRunDetails(run)
  })

/**
 * List runs for a job, most recent first.
 */
export const listRunsFn = createServerFn({ method: 'GET' })
  .inputValidator((data: unknown) => {
    if (
      !data ||
      typeof data !== 'object' ||
      !('jobId' in data) ||
      typeof (data as { jobId: unknown }).jobId !== 'string'
    ) {
      throw new Error('jobId is required')
    }
    return { jobId: (data as { jobId: string }).jobId }
  })
  .handler(async ({ data }): Promise<SerializableRun[]> => {
    const runs = getRunsByJobId(data.jobId)
    return runs.map(toSerializableRun)
  })

/**
 * Cancel a pending or running run.
 */
export const cancelRunFn = createServerFn({ method: 'POST' })
  .inputValidator(
    z.object({ runId: z.string().min(1, 'Run ID is required') }),
  )
  .handler(async ({ data }): Promise<SerializableRun> => {
    const run = getRunById(data.runId)
    if (!run) {
      throw new Error('Run not found')
    }

    if (run.status !== 'pending' && run.status !== 'running') {
      throw new Error(`Cannot cancel a run with status: ${run.status}`)
    }

    const updated = updateRunStatus(data.runId, 'cancelled')
    return toSerializableRun(updated)
  })

/**
 * Get paginated row results for a run. Optionally filter by status.
 */
export const getRunResultsFn = createServerFn({ method: 'GET' })
  .inputValidator((data: unknown) => {
    if (!data || typeof data !== 'object' || !('runId' in data)) {
      throw new Error('runId is required')
    }
    const d = data as {
      runId: string
      offset?: number
      limit?: number
      statusFilter?: RowStatusFilter
    }
    return {
      runId: String(d.runId),
      offset: Number(d.offset ?? 0),
      limit: Number(d.limit ?? 50),
      statusFilter: d.statusFilter ?? undefined,
    }
  })
  .handler(async ({ data }): Promise<RunResultsResponse> => {
    const { results, total } = readRunResults(
      data.runId,
      data.offset,
      data.limit,
      data.statusFilter,
    )
    return { results, total, offset: data.offset, limit: data.limit }
  })

/** Response shape for the zipped log download. */
export type DownloadRunLogResponse = {
  /** Base64-encoded zip file content. */
  data: string
  /** Suggested filename for the download. */
  fileName: string
}

/**
 * Collect a yazl ZipFile's output stream into a single Buffer.
 */
function collectZip(filePath: string, entryName: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const zipfile = new ZipFile()
    zipfile.addFile(filePath, entryName)
    zipfile.end()

    const chunks: Buffer[] = []
    zipfile.outputStream.on('data', (chunk) => chunks.push(chunk as Buffer))
    zipfile.outputStream.on('end', () => resolve(Buffer.concat(chunks)))
    zipfile.outputStream.on('error', reject)
  })
}

/**
 * Download the raw NDJSON log for a run as a zip file, base64-encoded.
 */
export const downloadRunLogFn = createServerFn({ method: 'GET' })
  .inputValidator((data: unknown) => {
    if (
      !data ||
      typeof data !== 'object' ||
      !('runId' in data) ||
      typeof (data as { runId: unknown }).runId !== 'string'
    ) {
      throw new Error('runId is required')
    }
    return { runId: (data as { runId: string }).runId }
  })
  .handler(async ({ data }): Promise<DownloadRunLogResponse> => {
    const filePath = getRunResultFilePath(data.runId)
    if (!filePath || !existsSync(filePath)) {
      throw new Error('No log file found for this run')
    }

    const zipData = await collectZip(filePath, 'results.ndjson')

    return {
      data: zipData.toString('base64'),
      fileName: `run-${data.runId}.zip`,
    }
  })

// ---------------------------------------------------------------------------
// Audience CSV
// ---------------------------------------------------------------------------

/** Response shape for the audience CSV download. */
export type DownloadAudienceCsvResponse = {
  /** Base64-encoded CSV file content. */
  data: string
  /** Suggested filename for the download. */
  fileName: string
}

/**
 * Download the audience CSV snapshot for a run, base64-encoded.
 */
export const downloadAudienceCsvFn = createServerFn({ method: 'GET' })
  .inputValidator((data: unknown) => {
    if (
      !data ||
      typeof data !== 'object' ||
      !('runId' in data) ||
      typeof (data as { runId: unknown }).runId !== 'string'
    ) {
      throw new Error('runId is required')
    }
    return { runId: (data as { runId: string }).runId }
  })
  .handler(async ({ data }): Promise<DownloadAudienceCsvResponse> => {
    const filePath = getAudienceFilePath(data.runId)
    if (!filePath || !existsSync(filePath)) {
      throw new Error('No audience file found for this run')
    }

    const csvData = readFileSync(filePath)

    return {
      data: csvData.toString('base64'),
      fileName: `audience-${data.runId}.csv`,
    }
  })

/**
 * Check if a run has an audience CSV file available for download.
 */
export const hasAudienceFileFn = createServerFn({ method: 'GET' })
  .inputValidator((data: unknown) => {
    if (
      !data ||
      typeof data !== 'object' ||
      !('runId' in data) ||
      typeof (data as { runId: unknown }).runId !== 'string'
    ) {
      throw new Error('runId is required')
    }
    return { runId: (data as { runId: string }).runId }
  })
  .handler(async ({ data }): Promise<{ available: boolean }> => {
    return { available: hasAudienceFile(data.runId) }
  })

// ---------------------------------------------------------------------------
// Run events (live log)
// ---------------------------------------------------------------------------

/** Response shape for run events polling. */
export type RunEventsResponse = {
  events: RunEvent[]
  nextCursor: number
}

/**
 * Get run events for the live log, with cursor-based incremental polling.
 * Pass `afterLine` from the previous response's `nextCursor` to only get new events.
 */
export const getRunEventsFn = createServerFn({ method: 'GET' })
  .inputValidator((data: unknown) => {
    if (!data || typeof data !== 'object' || !('runId' in data)) {
      throw new Error('runId is required')
    }
    const d = data as { runId: string; afterLine?: number }
    return {
      runId: String(d.runId),
      afterLine: Number(d.afterLine ?? 0),
    }
  })
  .handler(async ({ data }): Promise<RunEventsResponse> => {
    return readRunEvents(data.runId, data.afterLine)
  })
