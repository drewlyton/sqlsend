import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core'

// ---------------------------------------------------------------------------
// Connections — warehouse connections (BigQuery, etc.)
// ---------------------------------------------------------------------------
export const connections = sqliteTable('connections', {
  id: text('id').primaryKey(), // crypto.randomUUID()
  name: text('name').notNull(),
  type: text('type').notNull(), // 'bigquery'
  config: text('config').notNull(), // JSON string — encrypted or plaintext
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
  deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
})

export type ConnectionSelect = typeof connections.$inferSelect
export type ConnectionInsert = typeof connections.$inferInsert

// ---------------------------------------------------------------------------
// Settings — key/value store for app settings (admin password, etc.)
// ---------------------------------------------------------------------------
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
})

export type SettingSelect = typeof settings.$inferSelect
export type SettingInsert = typeof settings.$inferInsert

// ---------------------------------------------------------------------------
// Providers — send providers (Knock, Postmark, Loops, etc.)
// ---------------------------------------------------------------------------
export const providers = sqliteTable('providers', {
  id: text('id').primaryKey(), // crypto.randomUUID()
  name: text('name').notNull(),
  type: text('type').notNull(), // 'knock' | 'postmark' | 'loops'
  config: text('config').notNull(), // JSON string — API keys, etc.
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
  deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
})

export type ProviderSelect = typeof providers.$inferSelect
export type ProviderInsert = typeof providers.$inferInsert

// ---------------------------------------------------------------------------
// Jobs — scheduled or manual send jobs
// ---------------------------------------------------------------------------
export const jobs = sqliteTable('jobs', {
  id: text('id').primaryKey(), // crypto.randomUUID()
  name: text('name').notNull(),
  connectionId: text('connection_id').notNull(), // FK to connections
  providerId: text('provider_id').notNull(), // FK to providers
  sql: text('sql').notNull(),
  templateId: text('template_id').notNull(), // Provider's template/workflow ID
  columnMapping: text('column_mapping').notNull(), // JSON: Record<string, string>
  requiredVariables: text('required_variables').notNull(), // JSON: string[]
  schedule: text('schedule'), // Cron expression, null = manual only
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  maxRetries: integer('max_retries').notNull().default(3),
  maxRows: integer('max_rows').notNull().default(10000),
  timeoutSeconds: integer('timeout_seconds').notNull().default(3600),
  lastDryRunResult: text('last_dry_run_result'), // JSON: DryRunResult | null
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
  deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
})

export type JobSelect = typeof jobs.$inferSelect
export type JobInsert = typeof jobs.$inferInsert

// ---------------------------------------------------------------------------
// Runs — job execution records (state machine: pending → running → completed/failed/cancelled)
// ---------------------------------------------------------------------------
export const runs = sqliteTable('runs', {
  id: text('id').primaryKey(), // crypto.randomUUID()
  jobId: text('job_id').notNull(), // FK to jobs
  status: text('status').notNull(), // 'pending' | 'running' | 'completed' | 'failed' | 'cancelled'
  trigger: text('trigger').notNull(), // 'manual' | 'scheduled'
  rowCount: integer('row_count'), // total rows from query (null until query completes)
  sendAttempted: integer('send_attempted').notNull().default(0),
  sendSucceeded: integer('send_succeeded').notNull().default(0),
  sendFailed: integer('send_failed').notNull().default(0),
  error: text('error'), // error message if status is 'failed'
  attempts: integer('attempts').notNull().default(0), // retry attempt counter (0 = first try)
  nextRetryAt: integer('next_retry_at', { mode: 'timestamp_ms' }), // backoff timestamp for retry scheduling
  startedAt: integer('started_at', { mode: 'timestamp_ms' }),
  completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
})

export type RunSelect = typeof runs.$inferSelect
export type RunInsert = typeof runs.$inferInsert

// ---------------------------------------------------------------------------
// Run result files — pointers to NDJSON files containing per-row send results
// ---------------------------------------------------------------------------
export const runResultFiles = sqliteTable('run_result_files', {
  runId: text('run_id').primaryKey(), // FK to runs (1:1)
  filePath: text('file_path').notNull(), // e.g. data/runs/<run-id>/results.ndjson
  rowCount: integer('row_count').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
})

export type RunResultFileSelect = typeof runResultFiles.$inferSelect
export type RunResultFileInsert = typeof runResultFiles.$inferInsert

// ---------------------------------------------------------------------------
// Run audience files — CSV snapshots of the query results before sending
// ---------------------------------------------------------------------------
export const runAudienceFiles = sqliteTable('run_audience_files', {
  runId: text('run_id').primaryKey(), // FK to runs (1:1)
  filePath: text('file_path').notNull(), // e.g. data/runs/<run-id>/audience.csv
  rowCount: integer('row_count').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
})

export type RunAudienceFileSelect = typeof runAudienceFiles.$inferSelect
export type RunAudienceFileInsert = typeof runAudienceFiles.$inferInsert
