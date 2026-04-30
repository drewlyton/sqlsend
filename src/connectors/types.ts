// ---------------------------------------------------------------------------
// Shared types for all warehouse connectors
// ---------------------------------------------------------------------------

/** Supported warehouse types. Extend this union as new connectors are added. */
export type ConnectionType = 'bigquery' | 'postgres'

/** The contract all warehouse connector implementations must satisfy. */
export interface WarehouseConnector {
  executeQuery(sql: string, options?: QueryOptions): Promise<QueryResult>
  getQuerySchema(sql: string): Promise<ColumnSchema[]>
  testConnection(): Promise<TestResult>
}

export type QueryOptions = {
  /** Maximum number of rows to return (default: 10000). */
  maxRows?: number
  /** Query timeout in milliseconds (default: 30000). */
  timeoutMs?: number
}

export type QueryResult = {
  columns: ColumnSchema[]
  rows: Record<string, unknown>[]
  rowCount: number
  /** Bytes scanned by the query (BQ-specific, useful for cost awareness). */
  bytesProcessed?: number
  durationMs: number
}

export type ColumnSchema = {
  name: string
  /** Normalized type: 'string' | 'number' | 'boolean' | 'date' | 'json' | 'unknown' */
  type: string
  /** Warehouse-native type: 'STRING', 'INT64', 'TIMESTAMP', etc. */
  originalType: string
  nullable: boolean
}

export type TestResult = {
  success: boolean
  error?: string
  latencyMs: number
}
