import { createRequire } from 'node:module'
import { describe, it, expect, beforeEach } from 'vitest'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import * as schema from '../schema'
import { createConnectionQueries } from './connections'

import type BetterSqlite3 from 'better-sqlite3'

const require = createRequire(import.meta.url)
const Database = require('better-sqlite3') as typeof BetterSqlite3

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function createTestDb() {
  const sqlite = new Database(':memory:')
  sqlite.exec(`
    CREATE TABLE connections (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      config TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER
    );
  `)
  return drizzle(sqlite, { schema })
}

const sampleConfig = {
  projectId: 'my-bq-project',
  serviceAccountKey: '{"type":"service_account"}',
  location: 'US',
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('connection query helpers', () => {
  let queries: ReturnType<typeof createConnectionQueries>

  beforeEach(() => {
    queries = createConnectionQueries(createTestDb())
  })

  it('creates a connection and retrieves it by ID', () => {
    const created = queries.insertConnection({
      name: 'My BQ Warehouse',
      type: 'bigquery',
      config: sampleConfig,
    })

    const fetched = queries.getConnectionById(created.id)

    expect(fetched).not.toBeNull()
    expect(fetched!.name).toBe('My BQ Warehouse')
    expect(fetched!.type).toBe('bigquery')
    expect(fetched!.config).toEqual(sampleConfig)
  })

  it('returns null when getting a connection that does not exist', () => {
    expect(queries.getConnectionById('nonexistent-id')).toBeNull()
  })

  it('lists all connections', () => {
    queries.insertConnection({ name: 'Warehouse A', type: 'bigquery', config: {} })
    queries.insertConnection({ name: 'Warehouse B', type: 'bigquery', config: {} })

    const all = queries.getAllConnections()

    expect(all).toHaveLength(2)
    const names = all.map((c) => c.name)
    expect(names).toContain('Warehouse A')
    expect(names).toContain('Warehouse B')
  })

  it('returns an empty list when no connections exist', () => {
    expect(queries.getAllConnections()).toEqual([])
  })

  it('updates a connection and persists the changes', () => {
    const created = queries.insertConnection({
      name: 'Old Name',
      type: 'bigquery',
      config: { projectId: 'old-project' },
    })

    queries.updateConnection(created.id, {
      name: 'New Name',
      config: { projectId: 'new-project', location: 'EU' },
    })

    const fetched = queries.getConnectionById(created.id)
    expect(fetched!.name).toBe('New Name')
    expect(fetched!.config).toEqual({ projectId: 'new-project', location: 'EU' })
  })

  it('throws when updating a connection that does not exist', () => {
    expect(() => {
      queries.updateConnection('nonexistent', { name: 'Nope' })
    }).toThrow('Data source not found: nonexistent')
  })

  it('soft-deletes a connection so it no longer appears in get or list', () => {
    const conn = queries.insertConnection({
      name: 'To Delete',
      type: 'bigquery',
      config: {},
    })

    queries.deleteConnection(conn.id)

    expect(queries.getConnectionById(conn.id)).toBeNull()
    expect(queries.getAllConnections()).toHaveLength(0)
  })

  it('only hides deleted connections — others remain visible', () => {
    queries.insertConnection({ name: 'Keep', type: 'bigquery', config: {} })
    const toDelete = queries.insertConnection({ name: 'Remove', type: 'bigquery', config: {} })

    queries.deleteConnection(toDelete.id)

    const all = queries.getAllConnections()
    expect(all).toHaveLength(1)
    expect(all[0]!.name).toBe('Keep')
  })

  it('does not throw when deleting a nonexistent connection', () => {
    expect(() => queries.deleteConnection('nonexistent')).not.toThrow()
  })
})
