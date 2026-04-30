import { eq, isNull, and, desc } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { db } from '../index'
import { connections, type ConnectionSelect } from '../schema'
import type * as schema from '../schema'

// ---------------------------------------------------------------------------
// Domain types
// ---------------------------------------------------------------------------

/** Domain type for a warehouse connection with parsed config. */
export type Connection = {
  id: string
  name: string
  type: string
  config: Record<string, unknown>
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
}

/** Input for creating a new connection. */
export type ConnectionInsertInput = {
  name: string
  type: string
  config: Record<string, unknown>
}

/** Input for updating an existing connection (all fields optional). */
export type ConnectionUpdateInput = Partial<ConnectionInsertInput>

// ---------------------------------------------------------------------------
// Row → domain mapping
// ---------------------------------------------------------------------------

function toConnection(row: ConnectionSelect): Connection {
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

export function createConnectionQueries(database: DB) {
  return {
    /**
     * Insert a new connection. Generates a UUID, stringifies config,
     * and returns the created Connection.
     */
    insertConnection(input: ConnectionInsertInput): Connection {
      const now = new Date()
      const rows = database
        .insert(connections)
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

      return toConnection(rows[0]!)
    },

    /**
     * Get a single connection by ID. Returns null if not found or
     * soft-deleted.
     */
    getConnectionById(id: string): Connection | null {
      const rows = database
        .select()
        .from(connections)
        .where(and(eq(connections.id, id), isNull(connections.deletedAt)))
        .all()

      return rows.length > 0 ? toConnection(rows[0]!) : null
    },

    /**
     * List all non-deleted connections, most recent first.
     */
    getAllConnections(): Connection[] {
      const rows = database
        .select()
        .from(connections)
        .where(isNull(connections.deletedAt))
        .orderBy(desc(connections.createdAt))
        .all()

      return rows.map(toConnection)
    },

    /**
     * Update an existing connection. Accepts partial fields.
     * Always bumps `updatedAt`. Throws if the connection doesn't exist.
     */
    updateConnection(id: string, input: ConnectionUpdateInput): Connection {
      const set: Record<string, unknown> = { updatedAt: new Date() }

      if (input.name !== undefined) set.name = input.name
      if (input.type !== undefined) set.type = input.type
      if (input.config !== undefined) set.config = JSON.stringify(input.config)

      const rows = database
        .update(connections)
        .set(set)
        .where(eq(connections.id, id))
        .returning()
        .all()

      if (rows.length === 0) {
        throw new Error(`Data source not found: ${id}`)
      }

      return toConnection(rows[0]!)
    },

    /**
     * Soft-delete a connection by setting `deletedAt` to now.
     */
    deleteConnection(id: string): void {
      database
        .update(connections)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(eq(connections.id, id))
        .run()
    },
  }
}

// ---------------------------------------------------------------------------
// Pre-bound instances using the default app db
// ---------------------------------------------------------------------------

const queries = createConnectionQueries(db)

export const insertConnection = queries.insertConnection
export const getConnectionById = queries.getConnectionById
export const getAllConnections = queries.getAllConnections
export const updateConnection = queries.updateConnection
export const deleteConnection = queries.deleteConnection
