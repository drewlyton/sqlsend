import { getJobById } from '#/db/queries/jobs'
import { getConnectionById } from '#/db/queries/connections'
import { getProviderById } from '#/db/queries/providers'
import {
  updateRunStatus,
  updateRunProgress,
  getRunById,
  finalizeRunResults,
} from '#/db/queries/runs'
import { appendRowResults, ensureRunDir, type RowResult } from '#/db/queries/files'
import { createConnector as defaultCreateConnector } from '#/connectors/factory'
import { createProvider as defaultCreateProvider } from '#/providers/factory'
import { validateColumnMapping } from './dry-run'
import { isRetryEligible, queueRetry } from './retry'
import { isDevMode } from '#/lib/env'
import type { Run, RunStatus, RunStats } from '#/db/queries/runs'
import type { Job } from '#/db/queries/jobs'
import type { Connection } from '#/db/queries/connections'
import type { Provider } from '#/db/queries/providers'
import type { ConnectionType, WarehouseConnector } from '#/connectors/types'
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
}

// ---------------------------------------------------------------------------
// Runner — executes a single run end-to-end
// ---------------------------------------------------------------------------

/**
 * Execute a single run:
 * 1. Load job config (connection, provider, SQL, template, columnMapping)
 * 2. Execute query against warehouse
 * 3. Validate query columns against required variables
 * 4. Iterate rows: map → send → record results
 * 5. Finalize results and update run status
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

  console.log(`[runner] Starting run ${run.id} for job ${run.jobId}`)

  // Ensure the run's output directory exists
  d.ensureRunDir(run.id)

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
    // 2. Execute query against warehouse
    // -----------------------------------------------------------------------
    const connector = d.createConnector(
      connection.type as ConnectionType,
      connection.config,
      isDevMode,
    )

    console.log(`[runner] Run ${run.id}: Executing query (maxRows=${job.maxRows})`)
    const queryResult = await connector.executeQuery(job.sql, {
      maxRows: job.maxRows,
    })

    const { rows, columns } = queryResult
    console.log(
      `[runner] Run ${run.id}: Query returned ${rows.length} rows in ${queryResult.durationMs}ms`,
    )

    // Update rowCount on the run
    d.updateRunStatus(run.id, 'running', { rowCount: rows.length })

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
      d.updateRunStatus(run.id, 'failed', {
        rowCount: rows.length,
        error: `Missing required variables: ${missingVariables.join(', ')}`,
      })
      return
    }

    // -----------------------------------------------------------------------
    // 4. Create send provider
    // -----------------------------------------------------------------------
    const sendProvider = d.createProvider(
      provider.type as ProviderType,
      provider.config,
    )

    // Build reverse mapping: templateVariable → queryColumn
    const reverseMapping: Record<string, string> = {}
    for (const [queryCol, templateVar] of Object.entries(job.columnMapping)) {
      reverseMapping[templateVar] = queryCol
    }

    // -----------------------------------------------------------------------
    // 5. Iterate rows in batches: validate → sendBatch → record results
    // -----------------------------------------------------------------------
    let sendAttempted = 0
    let sendSucceeded = 0
    let sendFailed = 0

    for (let batchStart = 0; batchStart < rows.length; batchStart += BATCH_SIZE) {
      // Check cancellation before each batch
      if (await isCancelled(run.id, d)) {
        console.log(`[runner] Run ${run.id}: Cancelled after ${sendAttempted} sends`)
        d.finalizeRunResults(run.id)
        d.updateRunStatus(run.id, 'cancelled', {
          rowCount: rows.length,
          sendAttempted,
          sendSucceeded,
          sendFailed,
        })
        return
      }

      // Check timeout
      const elapsedSeconds = (Date.now() - startTime) / 1000
      if (elapsedSeconds > job.timeoutSeconds) {
        console.log(
          `[runner] Run ${run.id}: Timed out after ${elapsedSeconds.toFixed(0)}s`,
        )
        d.finalizeRunResults(run.id)
        d.updateRunStatus(run.id, 'failed', {
          rowCount: rows.length,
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

      const batchEnd = Math.min(batchStart + BATCH_SIZE, rows.length)
      const batchRows = rows.slice(batchStart, batchEnd)
      const batchResults: RowResult[] = []

      // Phase 1: Validate all rows — separate sendable from skipped
      const sendableItems: Array<{
        rowIndex: number
        params: SendParams
      }> = []

      for (let i = 0; i < batchRows.length; i++) {
        const row = batchRows[i]!
        const rowIndex = batchStart + i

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

      // Write batch results to NDJSON
      d.appendRowResults(run.id, batchResults)

      // Update progress in DB for UI polling
      d.updateRunProgress(run.id, { sendAttempted, sendSucceeded, sendFailed })
    }

    // -----------------------------------------------------------------------
    // 6. Finalize
    // -----------------------------------------------------------------------
    d.finalizeRunResults(run.id)
    d.updateRunStatus(run.id, 'completed', {
      rowCount: rows.length,
      sendAttempted,
      sendSucceeded,
      sendFailed,
    })

    console.log(
      `[runner] Run ${run.id}: Completed — ${sendSucceeded} sent, ${sendFailed} failed, ${sendAttempted - sendSucceeded - sendFailed} skipped`,
    )
  } catch (err) {
    // Infrastructure-level error → fail the whole run
    const errorMessage = err instanceof Error ? err.message : String(err)
    console.error(`[runner] Run ${run.id}: Failed with error:`, errorMessage)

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
        queueRetry(failedRun.id, failedRun.attempts)
      } else if (job.maxRetries > 0) {
        console.log(
          `[runner] Run ${run.id}: Max retries exhausted (${failedRun.attempts}/${job.maxRetries})`,
        )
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
