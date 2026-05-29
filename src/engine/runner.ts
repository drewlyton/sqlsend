import { existsSync } from 'node:fs'
import { getJobById } from '#/db/queries/jobs'
import { getConnectionById } from '#/db/queries/connections'
import { getProviderById } from '#/db/queries/providers'
import {
  updateRunStatus,
  updateRunProgress,
  getRunById,
  finalizeRunResults,
  finalizeAudienceFile,
} from '#/db/queries/runs'
import {
  appendRowResults,
  appendRunEvent,
  ensureRunDir,
  writeAudienceCsv,
  writeRowsFile,
  readRowsInBatches,
  countRowsFileLines,
  loadProcessedIndices,
  getRowsFilePath,
  type RowResult,
  type RowBatch,
  type ResumeStats,
  type RunEvent,
} from '#/db/queries/files'
import { createConnector as defaultCreateConnector } from '#/connectors/factory'
import { createProvider as defaultCreateProvider } from '#/providers/factory'
import { validateColumnMapping } from './dry-run'
import { isRetryEligible, queueRetry } from './retry'
import { isDevMode } from '#/lib/env'
import type { Run, RunStatus, RunStats } from '#/db/queries/runs'
import type { Job } from '#/db/queries/jobs'
import type { Connection } from '#/db/queries/connections'
import type { Provider } from '#/db/queries/providers'
import type { ConnectionType, WarehouseConnector, ColumnSchema } from '#/connectors/types'
import type { ProviderType, SendProvider, SendParams, Recipient } from '#/providers/types'

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Number of rows to process per batch before checking cancellation / updating progress. */
const BATCH_SIZE = 50

/**
 * Per-provider batch sizes for sendBatch() calls.
 * Within the BATCH_SIZE window, we may chunk further based on provider limits.
 */
const PROVIDER_BATCH_SIZES: Record<string, number> = {
  knock: 50,
  postmark: 500,
  loops: 10,
}

// ---------------------------------------------------------------------------
// Dependency injection types (same pattern as dry-run.ts)
// ---------------------------------------------------------------------------

export type RunnerDeps = {
  getJobById: (id: string) => Job | null
  getConnectionById: (id: string) => Connection | null
  getProviderById: (id: string) => Provider | null
  createConnector: (
    type: ConnectionType,
    config: Record<string, unknown>,
    devMode: boolean,
  ) => WarehouseConnector
  createProvider: (
    type: ProviderType,
    config: Record<string, unknown>,
  ) => SendProvider
  getRunById: (id: string) => Run | null
  updateRunStatus: (id: string, status: RunStatus, stats?: RunStats) => Run
  updateRunProgress: (
    id: string,
    stats: { sendAttempted: number; sendSucceeded: number; sendFailed: number },
  ) => void
  appendRowResults: (runId: string, results: RowResult[]) => void
  finalizeRunResults: (runId: string) => void
  ensureRunDir: (runId: string) => void
  writeAudienceCsv: (runId: string, columns: ColumnSchema[], rows: Record<string, unknown>[]) => void
  finalizeAudienceFile: (runId: string) => void
  writeRowsFile: (runId: string, rows: Record<string, unknown>[]) => void
  readRowsInBatches: (filePath: string, batchSize: number) => AsyncGenerator<RowBatch>
  countRowsFileLines: (filePath: string) => number
  loadProcessedIndices: (runId: string) => ResumeStats
  getRowsFilePath: (runId: string) => string
  appendRunEvent: (runId: string, event: RunEvent) => void
}

const defaultDeps: RunnerDeps = {
  getJobById,
  getConnectionById,
  getProviderById,
  createConnector: defaultCreateConnector,
  createProvider: defaultCreateProvider,
  getRunById,
  updateRunStatus,
  updateRunProgress,
  appendRowResults,
  finalizeRunResults,
  ensureRunDir,
  writeAudienceCsv,
  finalizeAudienceFile,
  writeRowsFile,
  readRowsInBatches,
  countRowsFileLines,
  loadProcessedIndices,
  getRowsFilePath,
  appendRunEvent,
}

// ---------------------------------------------------------------------------
// Event logging helper
// ---------------------------------------------------------------------------

/** Emit a structured event to the run's event log and also console.log. */
function logEvent(
  runId: string,
  level: RunEvent['level'],
  phase: RunEvent['phase'],
  message: string,
  deps: RunnerDeps,
): void {
  const event: RunEvent = {
    timestamp: new Date().toISOString(),
    level,
    phase,
    message,
  }
  try {
    deps.appendRunEvent(runId, event)
  } catch {
    // Non-fatal — don't let event logging break the run
  }

  const prefix = `[runner] Run ${runId}`
  if (level === 'error') {
    console.error(`${prefix}: ${message}`)
  } else {
    console.log(`${prefix}: ${message}`)
  }
}

// ---------------------------------------------------------------------------
// Runner — executes a single run end-to-end
// ---------------------------------------------------------------------------

/**
 * Execute a single run:
 * 1. Load job config (connection, provider, SQL, template, columnMapping)
 * 2. Prepare rows on disk (query + save, or resume from saved file)
 * 3. Validate query columns against required variables
 * 4. Iterate rows from disk: map → send (concurrently) → record results
 * 5. Finalize results and update run status
 *
 * Key design goals:
 * - Memory efficient: rows are read from disk in batches, not held in memory.
 * - Resumable: on retry, skips rows already processed in a prior attempt.
 * - Concurrent: sends execute in parallel, gated by the provider rate limiter.
 *
 * This function handles all its own error handling — callers should
 * still catch for unexpected panics.
 */
export async function executeRun(
  run: Run,
  deps: Partial<RunnerDeps> = {},
): Promise<void> {
  const d = { ...defaultDeps, ...deps }
  const startTime = Date.now()

  // Ensure the run's output directory exists
  d.ensureRunDir(run.id)

  logEvent(run.id, 'info', 'system', `Starting run for job ${run.jobId}`, d)

  // -------------------------------------------------------------------------
  // 1. Load job config
  // -------------------------------------------------------------------------
  const job = d.getJobById(run.jobId)
  if (!job) {
    d.updateRunStatus(run.id, 'failed', { error: `Job not found: ${run.jobId}` })
    return
  }

  const connection = d.getConnectionById(job.connectionId)
  if (!connection) {
    d.updateRunStatus(run.id, 'failed', {
      error: `Data source not found: ${job.connectionId}`,
    })
    return
  }

  const provider = d.getProviderById(job.providerId)
  if (!provider) {
    d.updateRunStatus(run.id, 'failed', {
      error: `Email sender not found: ${job.providerId}`,
    })
    return
  }

  try {
    // -----------------------------------------------------------------------
    // 2. Prepare rows on disk
    // -----------------------------------------------------------------------
    const rowsFilePath = d.getRowsFilePath(run.id)
    let totalRows: number
    let isResume = false

    if (existsSync(rowsFilePath)) {
      // RESUME PATH — rows file exists from a prior attempt
      isResume = true
      totalRows = d.countRowsFileLines(rowsFilePath)
      logEvent(run.id, 'info', 'system', `Resuming from saved rows file (${totalRows} rows)`, d)
    } else {
      // FIRST ATTEMPT — execute query and save to disk
      const connector = d.createConnector(
        connection.type as ConnectionType,
        connection.config,
        isDevMode,
      )

      logEvent(run.id, 'info', 'query', `Executing query (maxRows=${job.maxRows})`, d)
      const queryResult = await connector.executeQuery(job.sql, {
        maxRows: job.maxRows,
      })

      const { rows, columns } = queryResult
      totalRows = rows.length
      logEvent(run.id, 'success', 'query', `Query returned ${totalRows} rows in ${queryResult.durationMs}ms`, d)

      // Write rows to disk for memory-efficient batch processing
      d.writeRowsFile(run.id, rows)
      logEvent(run.id, 'info', 'system', `Saved ${totalRows} rows to disk`, d)

      // Save audience snapshot as CSV (non-fatal if it fails)
      try {
        d.writeAudienceCsv(run.id, columns, rows)
        d.finalizeAudienceFile(run.id)
        logEvent(run.id, 'info', 'system', `Saved audience CSV (${totalRows} rows, ${columns.length} columns)`, d)
      } catch (csvErr) {
        logEvent(run.id, 'error', 'system', `Failed to save audience CSV: ${csvErr instanceof Error ? csvErr.message : csvErr}`, d)
      }

      // -----------------------------------------------------------------------
      // 3. Validate query columns against required variables
      // -----------------------------------------------------------------------
      const requiredVarNames = job.requiredVariables
      const { missingVariables } = validateColumnMapping(
        columns,
        requiredVarNames,
        job.columnMapping,
      )

      if (missingVariables.length > 0) {
        logEvent(run.id, 'error', 'validate', `Missing required variables: ${missingVariables.join(', ')}`, d)
        d.updateRunStatus(run.id, 'failed', {
          rowCount: totalRows,
          error: `Missing required variables: ${missingVariables.join(', ')}`,
        })
        return
      }

      logEvent(run.id, 'success', 'validate', 'Column validation passed', d)

      // Release in-memory rows — from here on we read from disk
      // (The variable goes out of scope; let GC reclaim the memory.)
    }

    // Update rowCount on the run
    d.updateRunStatus(run.id, 'running', { rowCount: totalRows })

    // -----------------------------------------------------------------------
    // 4. Load resume state (processed indices from prior attempt)
    // -----------------------------------------------------------------------
    const resumeState = d.loadProcessedIndices(run.id)

    let sendAttempted = resumeState.sendAttempted
    let sendSucceeded = resumeState.sendSucceeded
    let sendFailed = resumeState.sendFailed

    if (resumeState.indices.size > 0) {
      logEvent(
        run.id, 'info', 'system',
        `Resuming — ${resumeState.indices.size} rows already processed (${resumeState.sendSucceeded} sent, ${resumeState.sendFailed} failed, ${resumeState.sendSkipped} skipped)`,
        d,
      )

      // Update progress to reflect what's already been done
      d.updateRunProgress(run.id, { sendAttempted, sendSucceeded, sendFailed })
    }

    // -----------------------------------------------------------------------
    // 5. Create send provider and build column mapping
    // -----------------------------------------------------------------------
    const sendProvider = d.createProvider(
      provider.type as ProviderType,
      provider.config,
    )

    const requiredVarNames = job.requiredVariables

    // Build reverse mapping: templateVariable → queryColumn
    const reverseMapping: Record<string, string> = {}
    for (const [queryCol, templateVar] of Object.entries(job.columnMapping)) {
      reverseMapping[templateVar] = queryCol
    }

    // -----------------------------------------------------------------------
    // 6. Iterate rows from disk in batches: validate → send → record results
    // -----------------------------------------------------------------------
    const totalBatches = Math.ceil(totalRows / BATCH_SIZE)
    let batchNumber = 0

    for await (const batch of d.readRowsInBatches(rowsFilePath, BATCH_SIZE)) {
      batchNumber++
      // Check cancellation before each batch
      if (await isCancelled(run.id, d)) {
        logEvent(run.id, 'warn', 'system', `Run cancelled after ${sendAttempted} sends`, d)
        d.finalizeRunResults(run.id)
        d.updateRunStatus(run.id, 'cancelled', {
          rowCount: totalRows,
          sendAttempted,
          sendSucceeded,
          sendFailed,
        })
        return
      }

      // Check timeout
      const elapsedSeconds = (Date.now() - startTime) / 1000
      if (elapsedSeconds > job.timeoutSeconds) {
        logEvent(run.id, 'error', 'system', `Run timed out after ${elapsedSeconds.toFixed(0)}s`, d)
        d.finalizeRunResults(run.id)
        d.updateRunStatus(run.id, 'failed', {
          rowCount: totalRows,
          sendAttempted,
          sendSucceeded,
          sendFailed,
          error: `Run timed out after ${job.timeoutSeconds}s`,
        })

        // Check retry eligibility for timeouts
        const timedOutRun = d.getRunById(run.id)
        if (timedOutRun && isRetryEligible(timedOutRun, job)) {
          queueRetry(timedOutRun.id, timedOutRun.attempts)
        }
        return
      }

      const batchEnd = Math.min(batch.startIndex + batch.rows.length, totalRows)
      logEvent(
        run.id, 'info', 'send',
        `Sending batch ${batchNumber} of ${totalBatches} (rows ${batch.startIndex + 1}-${batchEnd})`,
        d,
      )

      const batchResults: RowResult[] = []

      // Phase 1: Validate all rows — separate sendable from skipped
      // Skip rows that were already processed in a prior attempt.
      const sendableItems: Array<{
        rowIndex: number
        params: SendParams
      }> = []

      for (let i = 0; i < batch.rows.length; i++) {
        const row = batch.rows[i]!
        const rowIndex = batch.startIndex + i

        // Skip already-processed rows (resumability)
        if (resumeState.indices.has(rowIndex)) {
          continue
        }

        // Map query columns to template variables
        const variables: Record<string, unknown> = {}
        let skipReason: string | null = null

        for (const [templateVar, queryCol] of Object.entries(reverseMapping)) {
          const value = row[queryCol]

          // Check for null required variables
          if (value === null || value === undefined) {
            if (requiredVarNames.includes(templateVar)) {
              skipReason = `Missing required variable: ${templateVar} (column "${queryCol}" is null)`
              break
            }
          }

          variables[templateVar] = value
        }

        if (skipReason) {
          batchResults.push({
            rowIndex,
            recipientId: extractRecipientId(row, reverseMapping),
            status: 'skipped',
            error: skipReason,
            providerMessageId: null,
          })
          sendAttempted++
          continue
        }

        const recipient = extractRecipient(row, reverseMapping)
        sendableItems.push({
          rowIndex,
          params: {
            templateId: job.templateId,
            recipient,
            variables,
          },
        })
      }

      // Phase 2: Send via sendBatch() with provider-appropriate chunking
      // (Concurrency is handled inside each provider's sendBatch method.)
      if (sendableItems.length > 0) {
        const providerBatchSize =
          PROVIDER_BATCH_SIZES[provider.type] ?? BATCH_SIZE

        for (
          let chunkStart = 0;
          chunkStart < sendableItems.length;
          chunkStart += providerBatchSize
        ) {
          const chunk = sendableItems.slice(
            chunkStart,
            chunkStart + providerBatchSize,
          )
          const chunkParams = chunk.map((item) => item.params)

          try {
            const results = await sendProvider.sendBatch(chunkParams)

            for (let j = 0; j < results.length; j++) {
              const result = results[j]!
              const item = chunk[j]!
              batchResults.push({
                rowIndex: item.rowIndex,
                recipientId: result.recipientId,
                status: result.success ? 'sent' : 'failed',
                error: result.error ?? null,
                providerMessageId: result.providerMessageId ?? null,
              })
              sendAttempted++
              if (result.success) {
                sendSucceeded++
              } else {
                sendFailed++
              }
            }
          } catch (err) {
            // Entire chunk failed (e.g. network error) — mark all as failed
            const errorMsg = err instanceof Error ? err.message : String(err)
            for (const item of chunk) {
              batchResults.push({
                rowIndex: item.rowIndex,
                recipientId: item.params.recipient.id ?? item.params.recipient.email,
                status: 'failed',
                error: errorMsg,
                providerMessageId: null,
              })
              sendAttempted++
              sendFailed++
            }
          }
        }
      }

      // Sort results by rowIndex to maintain consistent ordering
      batchResults.sort((a, b) => a.rowIndex - b.rowIndex)

      // Write batch results to NDJSON (append-only log for resumability)
      d.appendRowResults(run.id, batchResults)

      // Update progress in DB for UI polling
      d.updateRunProgress(run.id, { sendAttempted, sendSucceeded, sendFailed })

      // Log batch completion
      const batchSent = batchResults.filter((r) => r.status === 'sent').length
      const batchFailed = batchResults.filter((r) => r.status === 'failed').length
      const batchSkipped = batchResults.filter((r) => r.status === 'skipped').length
      if (batchResults.length > 0) {
        const parts: string[] = []
        if (batchSent > 0) parts.push(`${batchSent} sent`)
        if (batchFailed > 0) parts.push(`${batchFailed} failed`)
        if (batchSkipped > 0) parts.push(`${batchSkipped} skipped`)
        logEvent(
          run.id,
          batchFailed > 0 ? 'warn' : 'success',
          'send',
          `Batch ${batchNumber} complete: ${parts.join(', ')}`,
          d,
        )
      }
    }

    // -----------------------------------------------------------------------
    // 7. Finalize
    // -----------------------------------------------------------------------
    d.finalizeRunResults(run.id)
    d.updateRunStatus(run.id, 'completed', {
      rowCount: totalRows,
      sendAttempted,
      sendSucceeded,
      sendFailed,
    })

    const skippedCount = sendAttempted - sendSucceeded - sendFailed
    logEvent(
      run.id, 'success', 'finalize',
      `Run completed — ${sendSucceeded} sent, ${sendFailed} failed, ${skippedCount} skipped` +
        (isResume ? ' (resumed from prior attempt)' : ''),
      d,
    )
  } catch (err) {
    // Infrastructure-level error → fail the whole run
    const errorMessage = err instanceof Error ? err.message : String(err)
    logEvent(run.id, 'error', 'finalize', `Run failed: ${errorMessage}`, d)

    try {
      d.finalizeRunResults(run.id)
    } catch {
      // Ignore — file might not exist yet
    }

    d.updateRunStatus(run.id, 'failed', { error: errorMessage })

    // Check retry eligibility — re-read the run to get current attempts
    const failedRun = d.getRunById(run.id)
    if (failedRun && job) {
      if (isRetryEligible(failedRun, job)) {
        logEvent(run.id, 'info', 'system', `Queuing retry attempt ${failedRun.attempts + 1}`, d)
        queueRetry(failedRun.id, failedRun.attempts)
      } else if (job.maxRetries > 0) {
        logEvent(run.id, 'warn', 'system', `Max retries exhausted (${failedRun.attempts}/${job.maxRetries})`, d)
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Check if a run has been cancelled by re-reading its status from DB.
 */
async function isCancelled(
  runId: string,
  deps: RunnerDeps,
): Promise<boolean> {
  const current = deps.getRunById(runId)
  return current?.status === 'cancelled'
}

/**
 * Extract a Recipient from a query row using the column mapping.
 *
 * Looks for mapped columns named 'email', 'userId'/'id', and 'name'.
 */
function extractRecipient(
  row: Record<string, unknown>,
  reverseMapping: Record<string, string>,
): Recipient {
  // reverseMapping: templateVar → queryCol
  // We need to find email, id, name from the mapped columns

  const emailCol = reverseMapping['email']
  const userIdCol = reverseMapping['userId'] ?? reverseMapping['id']
  const nameCol = reverseMapping['name']

  const email = emailCol ? String(row[emailCol] ?? '') : ''
  const id = userIdCol ? String(row[userIdCol] ?? '') : undefined
  const name = nameCol ? String(row[nameCol] ?? '') : undefined

  return { email, id, name }
}

/**
 * Extract a display recipient ID from a row (best-effort, for error logging).
 */
function extractRecipientId(
  row: Record<string, unknown>,
  reverseMapping: Record<string, string>,
): string {
  const emailCol = reverseMapping['email']
  const userIdCol = reverseMapping['userId'] ?? reverseMapping['id']

  if (emailCol && row[emailCol]) return String(row[emailCol])
  if (userIdCol && row[userIdCol]) return String(row[userIdCol])
  return 'unknown'
}
