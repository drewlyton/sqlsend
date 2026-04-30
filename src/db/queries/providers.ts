import { eq, isNull, and, desc } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { db } from '../index'
import { providers, type ProviderSelect } from '../schema'
import type * as schema from '../schema'

// ---------------------------------------------------------------------------
// Domain types
// ---------------------------------------------------------------------------

/** Domain type for a send provider with parsed config. */
export type Provider = {
  id: string
  name: string
  type: string
  config: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
}

/** Input for creating a new provider. */
export type ProviderInsertInput = {
  name: string
  type: string
  config: Record<string, unknown>
}

/** Input for updating an existing provider (all fields optional). */
export type ProviderUpdateInput = Partial<ProviderInsertInput>

// ---------------------------------------------------------------------------
// Row → domain mapping
// ---------------------------------------------------------------------------

function toProvider(row: ProviderSelect): Provider {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    config: JSON.parse(row.config) as Record<string, unknown>,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  }
}

// ---------------------------------------------------------------------------
// Query factory — accepts a db instance for testability
// ---------------------------------------------------------------------------

type DB = BetterSQLite3Database<typeof schema>

export function createProviderQueries(database: DB) {
  return {
    /**
     * Insert a new provider. Generates a UUID, stringifies config,
     * and returns the created Provider.
     */
    insertProvider(input: ProviderInsertInput): Provider {
      const now = new Date()
      const rows = database
        .insert(providers)
        .values({
          id: crypto.randomUUID(),
          name: input.name,
          type: input.type,
          config: JSON.stringify(input.config),
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .all()

      return toProvider(rows[0]!)
    },

    /**
     * Get a single provider by ID. Returns null if not found or
     * soft-deleted.
     */
    getProviderById(id: string): Provider | null {
      const rows = database
        .select()
        .from(providers)
        .where(and(eq(providers.id, id), isNull(providers.deletedAt)))
        .all()

      return rows.length > 0 ? toProvider(rows[0]!) : null
    },

    /**
     * List all non-deleted providers, most recent first.
     */
    getAllProviders(): Provider[] {
      const rows = database
        .select()
        .from(providers)
        .where(isNull(providers.deletedAt))
        .orderBy(desc(providers.createdAt))
        .all()

      return rows.map(toProvider)
    },

    /**
     * Update an existing provider. Accepts partial fields.
     * Always bumps `updatedAt`. Throws if the provider doesn't exist.
     */
    updateProvider(id: string, input: ProviderUpdateInput): Provider {
      const set: Record<string, unknown> = { updatedAt: new Date() }

      if (input.name !== undefined) set.name = input.name
      if (input.type !== undefined) set.type = input.type
      if (input.config !== undefined) set.config = JSON.stringify(input.config)

      const rows = database
        .update(providers)
        .set(set)
        .where(eq(providers.id, id))
        .returning()
        .all()

      if (rows.length === 0) {
        throw new Error(`Email sender not found: ${id}`)
      }

      return toProvider(rows[0]!)
    },

    /**
     * Soft-delete a provider by setting `deletedAt` to now.
     */
    deleteProvider(id: string): void {
      database
        .update(providers)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(eq(providers.id, id))
        .run()
    },
  }
}

// ---------------------------------------------------------------------------
// Pre-bound instances using the default app db
// ---------------------------------------------------------------------------

const queries = createProviderQueries(db)

export const insertProvider = queries.insertProvider
export const getProviderById = queries.getProviderById
export const getAllProviders = queries.getAllProviders
export const updateProvider = queries.updateProvider
export const deleteProvider = queries.deleteProvider
