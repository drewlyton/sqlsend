import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { db } from './index'

/**
 * Run all pending migrations. Called on app startup before
 * the server begins accepting requests.
 *
 * This is synchronous (better-sqlite3 is a sync driver).
 */
export function runMigrations() {
  migrate(db, { migrationsFolder: './src/db/migrations' })
}
