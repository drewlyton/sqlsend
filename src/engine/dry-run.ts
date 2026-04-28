import { getConnectionById } from '#/db/queries/connections'
import { getJobById } from '#/db/queries/jobs'
import { getProviderById } from '#/db/queries/providers'
import { createConnector } from '#/connectors/factory'
import { createProvider } from '#/providers/factory'
import { isDevMode } from '#/lib/env'
import type { ColumnSchema } from '#/connectors/types'
import type { TemplateVariable } from '#/providers/types'
import type { ProviderType } from '#/providers/types'
import type { ConnectionType } from '#/connectors/types'
import type { DryRunResult } from './types'

// ---------------------------------------------------------------------------
// Pure validation logic (exported for unit testing)
// ---------------------------------------------------------------------------

/**
 * Compare query columns (after column mapping) against required variables.
 *
 * @param queryColumns  — columns returned by the query
 * @param requiredVariables — variable names the template needs
 * @param columnMapping — queryColumn → templateVariable mapping
 *
 * @returns `{ missingVariables, unmappedColumns }`
 */
export function validateColumnMapping(
  queryColumns: ColumnSchema[],
  requiredVariables: string[],
  columnMapping: Record<string, string>,
): { missingVariables: string[]; unmappedColumns: string[] } {
  // Build a set of template variables that are covered by the mapping.
  // columnMapping is queryColumn → templateVariable.
  const mappedVariables = new Set(Object.values(columnMapping))

  // Build a set of query columns that are used in the mapping.
  const mappedQueryColumns = new Set(Object.keys(columnMapping))

  // Find required variables that have no mapped query column.
  const missingVariables = requiredVariables.filter(
    (variable) => !mappedVariables.has(variable),
  )

  // Find query columns not mapped to any variable (informational).
  const queryColumnNames = queryColumns.map((c) => c.name)
  const unmappedColumns = queryColumnNames.filter(
    (col) => !mappedQueryColumns.has(col),
  )

  return { missingVariables, unmappedColumns }
}

// ---------------------------------------------------------------------------
// Full dry-run function
// ---------------------------------------------------------------------------

/**
 * Execute a dry-run for a job: validate that the query returns the columns
 * the template needs, without sending anything.
 *
 * 1. Load job config from DB
 * 2. Load connection + provider from DB
 * 3. Get query schema via warehouse connector dry-run (free, no data scanned)
 * 4. Get template variables from provider (or use user-declared)
 * 5. Compare query columns (after mapping) against required variables
 * 6. Execute query with LIMIT 5 for sample rows
 * 7. Return DryRunResult
 */
export async function dryRun(jobId: string): Promise<DryRunResult> {
  // 1. Load job
  const job = getJobById(jobId)
  if (!job) {
    return errorResult(`Job not found: ${jobId}`)
  }

  // 2. Load connection and provider
  const connection = getConnectionById(job.connectionId)
  if (!connection) {
    return errorResult(`Connection not found: ${job.connectionId}`)
  }

  const provider = getProviderById(job.providerId)
  if (!provider) {
    return errorResult(`Provider not found: ${job.providerId}`)
  }

  try {
    // 3. Create warehouse connector and get query schema (dry-run — free)
    const connector = createConnector(
      connection.type as ConnectionType,
      connection.config,
      isDevMode,
    )
    const queryColumns = await connector.getQuerySchema(job.sql)

    // 4. Get template variables — try the provider API first, fall back to
    //    the user-declared variables from the job config.
    const sendProvider = createProvider(
      provider.type as ProviderType,
      provider.config,
    )

    let requiredVariables: TemplateVariable[]
    try {
      const providerVars = await sendProvider.getTemplateVariables(job.templateId)
      if (providerVars) {
        // Merge: use provider variables as the base, add any user-declared
        // variables not already present.
        const providerVarNames = new Set(providerVars.map((v) => v.name))
        const extraUserVars = job.requiredVariables
          .filter((name) => !providerVarNames.has(name))
          .map(
            (name): TemplateVariable => ({
              name,
              required: true,
            }),
          )
        requiredVariables = [...providerVars, ...extraUserVars]
      } else {
        // Provider doesn't support introspection — use user-declared variables.
        requiredVariables = job.requiredVariables.map(
          (name): TemplateVariable => ({
            name,
            required: true,
          }),
        )
      }
    } catch {
      // If getTemplateVariables fails, fall back to user-declared.
      requiredVariables = job.requiredVariables.map(
        (name): TemplateVariable => ({
          name,
          required: true,
        }),
      )
    }

    // 5. Compare columns against variables
    const requiredVarNames = requiredVariables
      .filter((v) => v.required)
      .map((v) => v.name)
    const { missingVariables, unmappedColumns } = validateColumnMapping(
      queryColumns,
      requiredVarNames,
      job.columnMapping,
    )

    // 6. Execute query with LIMIT 5 for sample rows
    let sampleRows: Record<string, unknown>[] = []
    let rowCount = 0
    try {
      const sampleResult = await connector.executeQuery(job.sql, { maxRows: 5 })
      sampleRows = sampleResult.rows
      rowCount = sampleResult.rowCount
    } catch {
      // Sample rows are best-effort — don't fail the dry-run over this.
    }

    // 7. Return result
    return {
      valid: missingVariables.length === 0,
      queryColumns,
      requiredVariables,
      missingVariables,
      unmappedColumns,
      sampleRows,
      rowCount,
    }
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : String(err))
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function errorResult(error: string): DryRunResult {
  return {
    valid: false,
    queryColumns: [],
    requiredVariables: [],
    missingVariables: [],
    unmappedColumns: [],
    sampleRows: [],
    rowCount: 0,
    error,
  }
}
