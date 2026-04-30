import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import {
  getAllConnections,
  getConnectionById,
  insertConnection,
  updateConnection as updateConnectionInDb,
} from '#/db/queries/connections'
import type { Connection } from '#/db/queries/connections'
import { getBigQueryConfigSchema } from '#/connectors/bigquery/config'
import { getPostgresConfigSchema } from '#/connectors/postgres/config'
import { createConnector } from '#/connectors/factory'
import { isDevMode } from '#/lib/env'
import type { ConnectionType, ColumnSchema } from '#/connectors/types'

// ---------------------------------------------------------------------------
// Serializable response types
// ---------------------------------------------------------------------------

/** JSON-safe primitive that TanStack Start can serialize over the wire. */
type JsonValue = string | number | boolean | null | undefined

/** Client-safe connection with config values guaranteed serializable. */
export type RedactedConnection = Omit<Connection, 'config'> & {
  config: Record<string, JsonValue>
}

/** Successful query preview result. */
export type QueryPreviewSuccess = {
  columns: ColumnSchema[]
  rows: Record<string, JsonValue>[]
  rowCount: number
  durationMs: number
  bytesProcessed: number | undefined
  error?: undefined
}

/** Failed query preview result. */
export type QueryPreviewError = {
  error: string
}

export type QueryPreviewResult = QueryPreviewSuccess | QueryPreviewError

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Sensitive config keys that should be masked before sending to the client. */
const SENSITIVE_KEYS = new Set(['serviceAccountKey', 'password'])

/** Strip sensitive fields from a connection before sending to the client. */
function redactConnection(conn: Connection): RedactedConnection {
  const config = { ...conn.config } as Record<string, JsonValue>
  for (const key of SENSITIVE_KEYS) {
    if (key in config) {
      config[key] = '***'
    }
  }
  return { ...conn, config }
}

/** Pick the right Zod config schema based on connection type and dev mode. */
function getConfigSchema(type: string) {
  switch (type) {
    case 'bigquery':
      return getBigQueryConfigSchema(isDevMode)
    case 'postgres':
      return getPostgresConfigSchema(isDevMode)
    default:
      throw new Error(`Unsupported connection type: ${type}`)
  }
}

// ---------------------------------------------------------------------------
// Validation schemas
// ---------------------------------------------------------------------------

const ConnectionTypeSchema = z.enum(['bigquery', 'postgres'])

const CreateConnectionSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  type: ConnectionTypeSchema,
  config: z.record(z.string(), z.unknown()),
})

const TestConnectionSchema = z.object({
  type: ConnectionTypeSchema,
  config: z.record(z.string(), z.unknown()),
})

const UpdateConnectionSchema = z.object({
  id: z.string().min(1, 'Connection ID is required'),
  name: z.string().min(1, 'Name is required').optional(),
  config: z.record(z.string(), z.unknown()).optional(),
})

const PreviewQuerySchema = z.object({
  connectionId: z.string().min(1, 'Connection ID is required'),
  sql: z.string().min(1, 'SQL query is required'),
})

// ---------------------------------------------------------------------------
// Server functions
// ---------------------------------------------------------------------------

/**
 * List all connections (redacted).
 */
export const listConnections = createServerFn({ method: 'GET' }).handler(
  async (): Promise<RedactedConnection[]> => {
    const connections = getAllConnections()
    return connections.map(redactConnection)
  },
)

/**
 * Get a single connection by ID (redacted). Throws 404 if not found.
 */
export const getConnection = createServerFn({ method: 'GET' })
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
  .handler(async ({ data }): Promise<RedactedConnection> => {
    const connection = getConnectionById(data.id)
    if (!connection) {
      throw new Error('Connection not found')
    }
    return redactConnection(connection)
  })

/**
 * Create a new connection. Validates type + config, persists to DB,
 * and returns the created connection (redacted).
 */
export const createConnection = createServerFn({ method: 'POST' })
  .inputValidator(CreateConnectionSchema)
  .handler(async ({ data }): Promise<RedactedConnection> => {
    // Validate config against the type-specific schema
    const configSchema = getConfigSchema(data.type)
    const configResult = configSchema.safeParse(data.config)
    if (!configResult.success) {
      throw new Error(
        `Invalid ${data.type} config: ${configResult.error.issues.map((i) => i.message).join('; ')}`,
      )
    }

    const created = insertConnection({
      name: data.name,
      type: data.type,
      config: configResult.data as Record<string, unknown>,
    })
    return redactConnection(created)
  })

/**
 * Test a warehouse connection using raw (unsaved) config from the form.
 * Returns the TestResult directly.
 */
export const testConnection = createServerFn({ method: 'POST' })
  .inputValidator(TestConnectionSchema)
  .handler(async ({ data }) => {
    // Validate config against the type-specific schema
    const configSchema = getConfigSchema(data.type)
    const configResult = configSchema.safeParse(data.config)
    if (!configResult.success) {
      throw new Error(
        `Invalid ${data.type} config: ${configResult.error.issues.map((i) => i.message).join('; ')}`,
      )
    }

    const connector = createConnector(
      data.type as ConnectionType,
      configResult.data as Record<string, unknown>,
      isDevMode,
    )
    return connector.testConnection()
  })

/**
 * Run a preview query against a saved connection.
 * Returns query results on success, or an error object on failure
 * (does NOT throw — the UI needs to display errors inline).
 */
export const previewQuery = createServerFn({ method: 'POST' })
  .inputValidator(PreviewQuerySchema)
  .handler(async ({ data }): Promise<QueryPreviewResult> => {
    const connection = getConnectionById(data.connectionId)
    if (!connection) {
      return { error: 'Connection not found' }
    }

    const connector = createConnector(
      connection.type as ConnectionType,
      connection.config,
      isDevMode,
    )

    try {
      const result = await connector.executeQuery(data.sql, { maxRows: 100 })
      return {
        columns: result.columns,
        rows: result.rows as Record<string, JsonValue>[],
        rowCount: result.rowCount,
        durationMs: result.durationMs,
        bytesProcessed: result.bytesProcessed,
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'An unknown error occurred'
      return { error: message }
    }
  })

/**
 * Update an existing connection. Merges partial config fields into the
 * existing config so callers can update individual fields without
 * resending everything. Returns the updated connection (redacted).
 */
export const updateConnectionFn = createServerFn({ method: 'POST' })
  .inputValidator(UpdateConnectionSchema)
  .handler(async ({ data }): Promise<RedactedConnection> => {
    const existing = getConnectionById(data.id)
    if (!existing) {
      throw new Error('Connection not found')
    }

    // Merge incoming config fields into the existing config.
    // Empty strings for sensitive fields (password, serviceAccountKey)
    // are ignored — keeps the existing value.
    const mergedConfig = { ...existing.config }
    if (data.config) {
      for (const [key, value] of Object.entries(data.config)) {
        // Skip empty strings for sensitive fields — keep existing value
        if (SENSITIVE_KEYS.has(key) && typeof value === 'string' && value === '') {
          continue
        }
        mergedConfig[key] = value
      }
    }

    const updated = updateConnectionInDb(data.id, {
      ...(data.name ? { name: data.name } : {}),
      config: mergedConfig,
    })

    return redactConnection(updated)
  })
