import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import * as schema from './schema'

import type BetterSqlite3 from 'better-sqlite3'

// better-sqlite3 is a CJS module — use createRequire for ESM compat
const require = createRequire(import.meta.url)
const Database = require('better-sqlite3') as typeof BetterSqlite3

const dbPath = process.env.SQLSEND_DATABASE_PATH || './data/sqlsend.db'

// Ensure the parent directory exists
mkdirSync(dirname(dbPath), { recursive: true })

const sqlite = new Database(dbPath)
sqlite.pragma('journal_mode = WAL')

export const db = drizzle(sqlite, { schema })

// Run pending migrations on startup (idempotent, sync)
import { runMigrations } from './migrate'
runMigrations()

// Start the job engine worker loop (idempotent — safe to call multiple times).
// Skip during tests to avoid side effects.
if (!process.env.VITEST) {
  import('#/engine/index').then(({ startEngine }) => startEngine())
}
