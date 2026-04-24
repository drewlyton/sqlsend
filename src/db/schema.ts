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
