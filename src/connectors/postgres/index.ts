import pg from 'pg'
import { mapPostgresOid } from './type-map'
import type { PostgresConfig } from './config'
import type {
  WarehouseConnector,
  QueryOptions,
  QueryResult,
  ColumnSchema,
  TestResult,
} from '../types'

export class PostgresConnector implements WarehouseConnector {
  private pool: pg.Pool

  constructor(config: PostgresConfig) {
    const sslEnabled = config.ssl !== 'false'

    this.pool = new pg.Pool({
      host: config.host,
      port: config.port ? Number(config.port) : 5432,
      database: config.database,
      user: config.user,
      password: config.password || undefined,
      ssl: sslEnabled ? { rejectUnauthorized: false } : false,
      // Keep pool small since each connector instance is short-lived
      max: 3,
      idleTimeoutMillis: 10_000,
    })
  }

  async testConnection(): Promise<TestResult> {
    const start = performance.now()
    let client: pg.PoolClient | undefined
    try {
      client = await this.pool.connect()
      await client.query('SELECT 1')
      return {
        success: true,
        latencyMs: Math.round(performance.now() - start),
      }
    } catch (err) {
      return {
        success: false,
        error: friendlyError(err),
        latencyMs: Math.round(performance.now() - start),
      }
    } finally {
      client?.release()
      await this.pool.end().catch(() => {})
    }
  }

  async executeQuery(sql: string, options?: QueryOptions): Promise<QueryResult> {
    const start = performance.now()
    const maxRows = options?.maxRows ?? 10_000

    let client: pg.PoolClient | undefined
    try {
      client = await this.pool.connect()

      // Wrap in a LIMIT to enforce maxRows
      const wrappedSql = `SELECT * FROM (${sql}) AS _sqlsend_q LIMIT ${maxRows}`
      const result = await client.query(wrappedSql)

      const durationMs = Math.round(performance.now() - start)

      const columns: ColumnSchema[] = (result.fields ?? []).map((f) => {
        const mapped = mapPostgresOid(f.dataTypeID)
        return {
          name: f.name,
          type: mapped.normalized,
          originalType: mapped.name,
          nullable: true, // PG doesn't expose nullability in query results
        }
      })

      return {
        columns,
        rows: result.rows as Record<string, unknown>[],
        rowCount: result.rows.length,
        durationMs,
      }
    } finally {
      client?.release()
      await this.pool.end().catch(() => {})
    }
  }

  async getQuerySchema(sql: string): Promise<ColumnSchema[]> {
    let client: pg.PoolClient | undefined
    try {
      client = await this.pool.connect()

      // LIMIT 0 fetches column metadata without scanning data
      const result = await client.query(
        `SELECT * FROM (${sql}) AS _sqlsend_q LIMIT 0`,
      )

      return (result.fields ?? []).map((f) => {
        const mapped = mapPostgresOid(f.dataTypeID)
        return {
          name: f.name,
          type: mapped.normalized,
          originalType: mapped.name,
          nullable: true,
        }
      })
    } finally {
      client?.release()
      await this.pool.end().catch(() => {})
    }
  }
}

// ---------------------------------------------------------------------------
// Error message helpers
// ---------------------------------------------------------------------------

function friendlyError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  const lower = message.toLowerCase()

  if (lower.includes('password authentication failed') || lower.includes('no pg_hba.conf entry')) {
    return `Authentication failed: check your username, password, and pg_hba.conf rules. (${message})`
  }
  if (lower.includes('does not exist') && lower.includes('database')) {
    return `Database not found: verify the database name is correct. (${message})`
  }
  if (lower.includes('enotfound') || lower.includes('econnrefused') || lower.includes('timeout')) {
    return `Could not connect to PostgreSQL: check host, port, and network connectivity. (${message})`
  }
  if (lower.includes('ssl') || lower.includes('certificate')) {
    return `SSL error: try toggling the SSL setting, or check your server's certificate configuration. (${message})`
  }

  return message
}
