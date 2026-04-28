import { eq } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { db } from '../index'
import { settings } from '../schema'
import type * as schema from '../schema'

// ---------------------------------------------------------------------------
// Query factory — accepts a db instance for testability
// ---------------------------------------------------------------------------

type DB = BetterSQLite3Database<typeof schema>

export function createSettingsQueries(database: DB) {
  return {
    /**
     * Get a setting value by key. Returns null if not found.
     */
    getSetting(key: string): string | null {
      const rows = database
        .select()
        .from(settings)
        .where(eq(settings.key, key))
        .all()

      return rows.length > 0 ? rows[0]!.value : null
    },

    /**
     * Set a setting value (upsert).
     */
    setSetting(key: string, value: string): void {
      const existing = database
        .select()
        .from(settings)
        .where(eq(settings.key, key))
        .all()

      if (existing.length > 0) {
        database
          .update(settings)
          .set({ value })
          .where(eq(settings.key, key))
          .run()
      } else {
        database.insert(settings).values({ key, value }).run()
      }
    },
  }
}

// ---------------------------------------------------------------------------
// Pre-bound instances using the default app db
// ---------------------------------------------------------------------------

const queries = createSettingsQueries(db)

export const getSetting = queries.getSetting
export const setSetting = queries.setSetting
