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
