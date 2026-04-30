import { getConnectionById } from '#/db/queries/connections'
import { getJobById } from '#/db/queries/jobs'
import { getProviderById } from '#/db/queries/providers'
import { createConnector as defaultCreateConnector } from '#/connectors/factory'
import { createProvider as defaultCreateProvider } from '#/providers/factory'
import { isDevMode } from '#/lib/env'
import type { ColumnSchema, WarehouseConnector } from '#/connectors/types'
import type { TemplateVariable, SendProvider } from '#/providers/types'
import type { ProviderType } from '#/providers/types'
import type { ConnectionType } from '#/connectors/types'
import type { Job } from '#/db/queries/jobs'
import type { Connection } from '#/db/queries/connections'
import type { Provider } from '#/db/queries/providers'
import type { DryRunResult } from './types'

// ---------------------------------------------------------------------------
// Dependency injection types
// ---------------------------------------------------------------------------

/**
 * Injectable dependencies for dryRun(). Defaults to the real implementations
 * when not provided — zero breaking changes for production callers.
 */
export type DryRunDeps = {
  /** Resolve a job by ID. */
  getJobById: (id: string) => Job | null
  /** Resolve a connection by ID. */
  getConnectionById: (id: string) => Connection | null
  /** Resolve a provider by ID. */
  getProviderById: (id: string) => Provider | null
  /** Create a warehouse connector. */
  createConnector: (
    type: ConnectionType,
    config: Record<string, unknown>,
    devMode: boolean,
  ) => WarehouseConnector
  /** Create a send provider. */
  createProvider: (
    type: ProviderType,
    config: Record<string, unknown>,
  ) => SendProvider
}

/** Default dependencies wired to the real implementations. */
const defaultDeps: DryRunDeps = {
  getJobById,
  getConnectionById,
  getProviderById,
  createConnector: defaultCreateConnector,
  createProvider: defaultCreateProvider,
}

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
 *
 * @param deps — optional dependency overrides for testing. Defaults to
 *               real DB queries and factory functions.
 */
export async function dryRun(
  jobId: string,
  deps: Partial<DryRunDeps> = {},
): Promise<DryRunResult> {
  const d = { ...defaultDeps, ...deps }

  // 1. Load job
  const job = d.getJobById(jobId)
  if (!job) {
    return errorResult(`Job not found: ${jobId}`)
  }

  // 2. Load connection and provider
  const connection = d.getConnectionById(job.connectionId)
  if (!connection) {
    return errorResult(`Data source not found: ${job.connectionId}`)
  }

  const provider = d.getProviderById(job.providerId)
  if (!provider) {
    return errorResult(`Email sender not found: ${job.providerId}`)
  }

  try {
    // 3. Create warehouse connector and get query schema (dry-run — free)
    const connector = d.createConnector(
      connection.type as ConnectionType,
      connection.config,
      isDevMode,
    )
    const queryColumns = await connector.getQuerySchema(job.sql)

    // 4. Get template variables — try the provider API first, fall back to
    //    the user-declared variables from the job config.
    const sendProvider = d.createProvider(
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

    // 5. Add provider-required recipient columns to the variable list
    const recipientCols = sendProvider.getRequiredRecipientColumns()
    const existingNames = new Set(requiredVariables.map((v) => v.name))
    for (const col of recipientCols) {
      if (!existingNames.has(col.name)) {
        requiredVariables.push({ name: col.name, required: true })
      }
    }

    // 6. Compare columns against variables
    const requiredVarNames = requiredVariables
      .filter((v) => v.required)
      .map((v) => v.name)
    const { missingVariables, unmappedColumns } = validateColumnMapping(
      queryColumns,
      requiredVarNames,
      job.columnMapping,
    )

    // 7. Execute query with LIMIT 5 for sample rows
    let sampleRows: Record<string, unknown>[] = []
    let rowCount = 0
    try {
      const sampleResult = await connector.executeQuery(job.sql, { maxRows: 5 })
      sampleRows = sampleResult.rows
      rowCount = sampleResult.rowCount
    } catch {
      // Sample rows are best-effort — don't fail the dry-run over this.
    }

    // 8. Return result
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
