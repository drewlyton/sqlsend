import { createRequire } from 'node:module'
import { describe, it, expect, beforeEach } from 'vitest'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import * as schema from '../schema'
import { createProviderQueries } from './providers'

import type BetterSqlite3 from 'better-sqlite3'

const require = createRequire(import.meta.url)
const Database = require('better-sqlite3') as typeof BetterSqlite3

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function createTestDb() {
  const sqlite = new Database(':memory:')
  sqlite.exec(`
    CREATE TABLE providers (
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
  apiKey: 'sk_test_abc123',
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('provider query helpers', () => {
  let queries: ReturnType<typeof createProviderQueries>

  beforeEach(() => {
    queries = createProviderQueries(createTestDb())
  })

  it('creates a provider and retrieves it by ID', () => {
    const created = queries.insertProvider({
      name: 'My Knock Provider',
      type: 'knock',
      config: sampleConfig,
    })

    const fetched = queries.getProviderById(created.id)

    expect(fetched).not.toBeNull()
    expect(fetched!.name).toBe('My Knock Provider')
    expect(fetched!.type).toBe('knock')
    expect(fetched!.config).toEqual(sampleConfig)
  })

  it('returns null when getting a provider that does not exist', () => {
    expect(queries.getProviderById('nonexistent-id')).toBeNull()
  })

  it('lists all providers', () => {
    queries.insertProvider({ name: 'Knock', type: 'knock', config: { apiKey: 'k1' } })
    queries.insertProvider({ name: 'Postmark', type: 'postmark', config: { serverToken: 'pm1' } })

    const all = queries.getAllProviders()

    expect(all).toHaveLength(2)
    const names = all.map((p) => p.name)
    expect(names).toContain('Knock')
    expect(names).toContain('Postmark')
  })

  it('returns an empty list when no providers exist', () => {
    expect(queries.getAllProviders()).toEqual([])
  })

  it('updates a provider and persists the changes', () => {
    const created = queries.insertProvider({
      name: 'Old Name',
      type: 'knock',
      config: { apiKey: 'old-key' },
    })

    queries.updateProvider(created.id, {
      name: 'New Name',
      config: { apiKey: 'new-key' },
    })

    const fetched = queries.getProviderById(created.id)
    expect(fetched!.name).toBe('New Name')
    expect(fetched!.config).toEqual({ apiKey: 'new-key' })
  })

  it('throws when updating a provider that does not exist', () => {
    expect(() => {
      queries.updateProvider('nonexistent', { name: 'Nope' })
    }).toThrow('Email sender not found: nonexistent')
  })

  it('soft-deletes a provider so it no longer appears in get or list', () => {
    const provider = queries.insertProvider({
      name: 'To Delete',
      type: 'knock',
      config: {},
    })

    queries.deleteProvider(provider.id)

    expect(queries.getProviderById(provider.id)).toBeNull()
    expect(queries.getAllProviders()).toHaveLength(0)
  })

  it('only hides deleted providers — others remain visible', () => {
    queries.insertProvider({ name: 'Keep', type: 'knock', config: {} })
    const toDelete = queries.insertProvider({ name: 'Remove', type: 'postmark', config: {} })

    queries.deleteProvider(toDelete.id)

    const all = queries.getAllProviders()
    expect(all).toHaveLength(1)
    expect(all[0]!.name).toBe('Keep')
  })

  it('does not throw when deleting a nonexistent provider', () => {
    expect(() => queries.deleteProvider('nonexistent')).not.toThrow()
  })
})
