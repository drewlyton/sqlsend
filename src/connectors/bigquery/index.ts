import { BigQuery } from '@google-cloud/bigquery'
import { mapBigQueryType } from './type-map'
import type { BigQueryConfig } from './config'
import type {
  WarehouseConnector,
  QueryOptions,
  QueryResult,
  ColumnSchema,
  TestResult,
} from '../types'

export class BigQueryConnector implements WarehouseConnector {
  private client: BigQuery
  private location: string

  constructor(private config: BigQueryConfig) {
    // If a service account key is provided, use explicit credentials.
    // Otherwise fall back to Application Default Credentials (ADC),
    // which picks up local gcloud credentials in dev.
    const credentials = config.serviceAccountKey
      ? (JSON.parse(config.serviceAccountKey) as {
          client_email: string
          private_key: string
        })
      : undefined

    this.client = new BigQuery({
      projectId: config.projectId,
      ...(credentials ? { credentials } : {}),
    })
    this.location = config.location ?? 'US'
  }

  async testConnection(): Promise<TestResult> {
    const start = performance.now()
    try {
      await this.client.query({
        query: 'SELECT 1',
        location: this.location,
      })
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
    }
  }

  async executeQuery(sql: string, options?: QueryOptions): Promise<QueryResult> {
    const start = performance.now()
    const maxResults = options?.maxRows ?? 10_000

    const [job] = await this.client.createQueryJob({
      query: sql,
      location: this.location,
      defaultDataset: this.config.defaultDataset
        ? { datasetId: this.config.defaultDataset }
        : undefined,
      maximumBytesBilled: undefined,
    })

    const [rows] = await job.getQueryResults({ maxResults })

    const durationMs = Math.round(performance.now() - start)
    const metadata = job.metadata

    // Extract schema fields from the job metadata.
    // The BQ SDK puts them in statistics.query.schema.fields after the job runs.
    const schemaFields: Array<{ name: string; type: string; mode?: string }> =
      metadata?.statistics?.query?.schema?.fields ?? []

    // If we didn't get schema from statistics, try to derive columns from
    // the first row of results (fallback).
    const columns: ColumnSchema[] =
      schemaFields.length > 0
        ? schemaFields.map((f) => ({
            name: f.name,
            type: mapBigQueryType(f.type),
            originalType: f.type,
            nullable: f.mode !== 'REQUIRED',
          }))
        : rows.length > 0
          ? Object.keys(rows[0]!).map((key) => ({
              name: key,
              type: 'unknown',
              originalType: 'UNKNOWN',
              nullable: true,
            }))
          : []

    const bytesProcessed = metadata?.statistics?.totalBytesProcessed
      ? Number(metadata.statistics.totalBytesProcessed)
      : undefined

    return {
      columns,
      rows: rows as Record<string, unknown>[],
      rowCount: rows.length,
      bytesProcessed,
      durationMs,
    }
  }

  async getQuerySchema(sql: string): Promise<ColumnSchema[]> {
    const [job] = await this.client.createQueryJob({
      query: sql,
      dryRun: true,
      location: this.location,
      defaultDataset: this.config.defaultDataset
        ? { datasetId: this.config.defaultDataset }
        : undefined,
    })

    const fields: Array<{ name: string; type: string; mode?: string }> =
      job.metadata?.statistics?.query?.schema?.fields ?? []

    return fields.map((f) => ({
      name: f.name,
      type: mapBigQueryType(f.type),
      originalType: f.type,
      nullable: f.mode !== 'REQUIRED',
    }))
  }
}

// ---------------------------------------------------------------------------
// Error message helpers
// ---------------------------------------------------------------------------

function friendlyError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  const lower = message.toLowerCase()

  if (lower.includes('invalid_grant') || lower.includes('unauthorized') || lower.includes('permission')) {
    return `Authentication failed: check your service account key and project permissions. (${message})`
  }
  if (lower.includes('not found') && lower.includes('project')) {
    return `Project not found: verify the project ID is correct. (${message})`
  }
  if (lower.includes('enotfound') || lower.includes('econnrefused') || lower.includes('network')) {
    return `Could not connect to BigQuery: check your network connection. (${message})`
  }

  return message
}
