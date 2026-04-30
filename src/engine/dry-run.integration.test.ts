import { describe, it, expect } from 'vitest'
import { dryRun } from './dry-run'
import type { DryRunDeps } from './dry-run'
import type { Job } from '#/db/queries/jobs'
import type { Connection } from '#/db/queries/connections'
import type { Provider } from '#/db/queries/providers'
import type {
  WarehouseConnector,
  ColumnSchema,
  QueryResult,
} from '#/connectors/types'
import type { SendProvider, TemplateVariable } from '#/providers/types'

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const now = new Date()

function col(name: string, type = 'string'): ColumnSchema {
  return { name, type, originalType: type.toUpperCase(), nullable: true }
}

function makeConnection(overrides?: Partial<Connection>): Connection {
  return {
    id: 'conn-1',
    name: 'Test BQ',
    type: 'bigquery',
    config: { projectId: 'test-project' },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...overrides,
  }
}

function makeProvider(overrides?: Partial<Provider>): Provider {
  return {
    id: 'prov-1',
    name: 'Test Knock',
    type: 'knock',
    config: { apiKey: 'sk_test_123' },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...overrides,
  }
}

function makeJob(overrides?: Partial<Job>): Job {
  return {
    id: 'job-1',
    name: 'Test Job',
    connectionId: 'conn-1',
    providerId: 'prov-1',
    sql: 'SELECT email, first_name FROM users',
    templateId: 'welcome-workflow',
    columnMapping: { email: 'email', first_name: 'first_name' },
    requiredVariables: ['email', 'first_name'],
    schedule: null,
    enabled: true,
    maxRetries: 3,
    maxRows: 10000,
    timeoutSeconds: 3600,
    lastDryRunResult: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...overrides,
  }
}

/** Create a mock WarehouseConnector that returns canned results. */
function mockConnector(columns: ColumnSchema[]): WarehouseConnector {
  const sampleRow: Record<string, unknown> = {}
  for (const col of columns) {
    sampleRow[col.name] = `sample_${col.name}`
  }

  return {
    async getQuerySchema() {
      return columns
    },
    async executeQuery(): Promise<QueryResult> {
      return {
        columns,
        rows: [sampleRow],
        rowCount: 1,
        durationMs: 10,
      }
    },
    async testConnection() {
      return { success: true, latencyMs: 5 }
    },
  }
}

/** Create a mock SendProvider. */
function mockSendProvider(
  templateVars: TemplateVariable[] | null,
  recipientCols: { name: string; description: string }[] = [],
): SendProvider {
  return {
    async send() {
      return { success: true, recipientId: 'r1' }
    },
    async sendBatch() {
      return [{ success: true, recipientId: 'r1' }]
    },
    async getTemplateVariables() {
      return templateVars
    },
    async testConnection() {
      return { success: true, latencyMs: 5 }
    },
    getRequiredRecipientColumns() {
      return recipientCols
    },
    async listTemplates() {
      return null
    },
  }
}

/** Build DryRunDeps from test data. */
function makeDeps(opts: {
  job?: Job
  connection?: Connection
  provider?: Provider
  columns?: ColumnSchema[]
  templateVars?: TemplateVariable[] | null
  recipientCols?: { name: string; description: string }[]
}): Partial<DryRunDeps> {
  const job = opts.job ?? makeJob()
  const connection = opts.connection ?? makeConnection()
  const provider = opts.provider ?? makeProvider()
  const columns = opts.columns ?? [col('email'), col('first_name')]
  const templateVars =
    opts.templateVars !== undefined ? opts.templateVars : null
  const recipientCols = opts.recipientCols ?? []

  return {
    getJobById: (id) => (id === job.id ? job : null),
    getConnectionById: (id) => (id === connection.id ? connection : null),
    getProviderById: (id) => (id === provider.id ? provider : null),
    createConnector: () => mockConnector(columns),
    createProvider: () => mockSendProvider(templateVars, recipientCols),
  }
}

// ---------------------------------------------------------------------------
// Integration tests
// ---------------------------------------------------------------------------

describe('dryRun integration', () => {
  it('returns valid when all required variables are mapped to query columns', async () => {
    const result = await dryRun(
      'job-1',
      makeDeps({
        columns: [col('email'), col('first_name')],
      }),
    )

    expect(result.valid).toBe(true)
    expect(result.missingVariables).toEqual([])
    expect(result.unmappedColumns).toEqual([])
    expect(result.queryColumns).toHaveLength(2)
    expect(result.sampleRows).toHaveLength(1)
    expect(result.error).toBeUndefined()
  })

  it('reports missing variables when query lacks a mapped column for a required variable', async () => {
    const result = await dryRun(
      'job-1',
      makeDeps({
        job: makeJob({
          requiredVariables: ['email', 'first_name', 'trial_end_date'],
          columnMapping: { email: 'email', first_name: 'first_name' },
        }),
        columns: [col('email'), col('first_name')],
      }),
    )

    expect(result.valid).toBe(false)
    expect(result.missingVariables).toEqual(['trial_end_date'])
    expect(result.error).toBeUndefined()
  })

  it('reports unmapped columns that are not used by the template', async () => {
    const result = await dryRun(
      'job-1',
      makeDeps({
        job: makeJob({
          requiredVariables: ['email', 'first_name'],
          columnMapping: { email: 'email', first_name: 'first_name' },
        }),
        columns: [col('email'), col('first_name'), col('internal_id')],
      }),
    )

    expect(result.valid).toBe(true)
    expect(result.unmappedColumns).toEqual(['internal_id'])
    expect(result.missingVariables).toEqual([])
  })

  it('reports both missing variables and unmapped columns', async () => {
    const result = await dryRun(
      'job-1',
      makeDeps({
        job: makeJob({
          requiredVariables: ['email', 'first_name', 'trial_end_date'],
          columnMapping: { email: 'email', first_name: 'first_name' },
        }),
        columns: [col('email'), col('first_name'), col('internal_id')],
      }),
    )

    expect(result.valid).toBe(false)
    expect(result.missingVariables).toEqual(['trial_end_date'])
    expect(result.unmappedColumns).toEqual(['internal_id'])
  })

  it('falls back to user-declared requiredVariables when provider returns null', async () => {
    const result = await dryRun(
      'job-1',
      makeDeps({
        job: makeJob({
          requiredVariables: ['email', 'first_name'],
          columnMapping: { email: 'email', first_name: 'first_name' },
        }),
        columns: [col('email'), col('first_name')],
        templateVars: null,
      }),
    )

    expect(result.valid).toBe(true)
    expect(result.requiredVariables).toEqual([
      { name: 'email', required: true },
      { name: 'first_name', required: true },
    ])
  })

  it('merges provider variables with user-declared variables', async () => {
    const result = await dryRun(
      'job-1',
      makeDeps({
        job: makeJob({
          requiredVariables: ['email', 'first_name', 'custom_var'],
          columnMapping: {
            email: 'email',
            first_name: 'first_name',
            custom_col: 'custom_var',
          },
        }),
        columns: [col('email'), col('first_name'), col('custom_col')],
        // Provider knows about email and first_name but not custom_var
        templateVars: [
          { name: 'email', required: true },
          { name: 'first_name', required: true },
        ],
      }),
    )

    expect(result.valid).toBe(true)
    // custom_var should be added from user-declared since provider didn't have it
    expect(result.requiredVariables).toEqual([
      { name: 'email', required: true },
      { name: 'first_name', required: true },
      { name: 'custom_var', required: true },
    ])
  })

  it('returns an error result when the job is not found', async () => {
    const result = await dryRun('nonexistent', makeDeps({}))

    expect(result.valid).toBe(false)
    expect(result.error).toBe('Job not found: nonexistent')
  })

  it('returns an error result when the connection is not found', async () => {
    const result = await dryRun(
      'job-1',
      makeDeps({
        job: makeJob({ connectionId: 'missing-conn' }),
      }),
    )

    expect(result.valid).toBe(false)
    expect(result.error).toBe('Data source not found: missing-conn')
  })

  it('returns an error result when the provider is not found', async () => {
    const result = await dryRun(
      'job-1',
      makeDeps({
        job: makeJob({ providerId: 'missing-prov' }),
      }),
    )

    expect(result.valid).toBe(false)
    expect(result.error).toBe('Email sender not found: missing-prov')
  })

  it('handles column mapping where column names differ from variable names', async () => {
    const result = await dryRun(
      'job-1',
      makeDeps({
        job: makeJob({
          requiredVariables: ['recipient_email', 'name'],
          columnMapping: { user_email: 'recipient_email', full_name: 'name' },
        }),
        columns: [col('user_email'), col('full_name')],
      }),
    )

    expect(result.valid).toBe(true)
    expect(result.missingVariables).toEqual([])
    expect(result.unmappedColumns).toEqual([])
  })

  it('includes sample rows and row count in the result', async () => {
    const result = await dryRun(
      'job-1',
      makeDeps({
        columns: [col('email'), col('first_name')],
      }),
    )

    expect(result.sampleRows).toHaveLength(1)
    expect(result.sampleRows[0]).toHaveProperty('email')
    expect(result.sampleRows[0]).toHaveProperty('first_name')
    expect(result.rowCount).toBe(1)
  })

  it('validates provider recipient columns are present in query', async () => {
    const result = await dryRun(
      'job-1',
      makeDeps({
        job: makeJob({
          requiredVariables: ['projectId'],
          columnMapping: { projectId: 'projectId', email: 'email' },
        }),
        columns: [col('projectId'), col('email')],
        recipientCols: [
          { name: 'userId', description: 'Knock user ID' },
          { name: 'email', description: 'Recipient email' },
        ],
      }),
    )

    // email is present but userId is missing from the query
    expect(result.valid).toBe(false)
    expect(result.missingVariables).toContain('userId')
    expect(result.missingVariables).not.toContain('email')
  })

  it('passes when all recipient columns are present', async () => {
    const result = await dryRun(
      'job-1',
      makeDeps({
        job: makeJob({
          requiredVariables: ['projectId'],
          columnMapping: {
            projectId: 'projectId',
            email: 'email',
            userId: 'userId',
          },
        }),
        columns: [col('projectId'), col('email'), col('userId')],
        recipientCols: [
          { name: 'userId', description: 'Knock user ID' },
          { name: 'email', description: 'Recipient email' },
        ],
      }),
    )

    expect(result.valid).toBe(true)
    expect(result.missingVariables).toEqual([])
  })
})
