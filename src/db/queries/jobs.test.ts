import { createRequire } from 'node:module'
import { describe, it, expect, beforeEach } from 'vitest'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import * as schema from '../schema'
import { createJobQueries } from './jobs'

import type BetterSqlite3 from 'better-sqlite3'

const require = createRequire(import.meta.url)
const Database = require('better-sqlite3') as typeof BetterSqlite3

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function createTestDb() {
  const sqlite = new Database(':memory:')
  sqlite.exec(`
    CREATE TABLE jobs (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      sql TEXT NOT NULL,
      template_id TEXT NOT NULL,
      column_mapping TEXT NOT NULL,
      required_variables TEXT NOT NULL,
      schedule TEXT,
      enabled INTEGER DEFAULT 1 NOT NULL,
      max_retries INTEGER DEFAULT 3 NOT NULL,
      max_rows INTEGER DEFAULT 10000 NOT NULL,
      timeout_seconds INTEGER DEFAULT 3600 NOT NULL,
      last_dry_run_result TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER
    );
  `)
  return drizzle(sqlite, { schema })
}

const sampleJobInput = {
  name: 'Welcome Email Job',
  connectionId: 'conn-123',
  providerId: 'prov-456',
  sql: 'SELECT email, first_name FROM users WHERE signed_up_today = true',
  templateId: 'welcome-workflow',
  columnMapping: { email: 'email', first_name: 'first_name' },
  requiredVariables: ['email', 'first_name'],
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('job query helpers', () => {
  let queries: ReturnType<typeof createJobQueries>

  beforeEach(() => {
    queries = createJobQueries(createTestDb())
  })

  it('creates a job and retrieves it by ID', () => {
    const created = queries.insertJob(sampleJobInput)

    const fetched = queries.getJobById(created.id)

    expect(fetched).not.toBeNull()
    expect(fetched!.name).toBe('Welcome Email Job')
    expect(fetched!.connectionId).toBe('conn-123')
    expect(fetched!.providerId).toBe('prov-456')
    expect(fetched!.sql).toBe(sampleJobInput.sql)
    expect(fetched!.templateId).toBe('welcome-workflow')
    expect(fetched!.columnMapping).toEqual({ email: 'email', first_name: 'first_name' })
    expect(fetched!.requiredVariables).toEqual(['email', 'first_name'])
  })

  it('uses sensible defaults for optional fields', () => {
    const created = queries.insertJob(sampleJobInput)

    expect(created.schedule).toBeNull()
    expect(created.enabled).toBe(true)
    expect(created.maxRetries).toBe(3)
    expect(created.maxRows).toBe(10000)
    expect(created.timeoutSeconds).toBe(3600)
  })

  it('allows overriding optional fields', () => {
    const created = queries.insertJob({
      ...sampleJobInput,
      schedule: '0 9 * * 1',
      enabled: false,
      maxRetries: 5,
      maxRows: 500,
      timeoutSeconds: 1800,
    })

    expect(created.schedule).toBe('0 9 * * 1')
    expect(created.enabled).toBe(false)
    expect(created.maxRetries).toBe(5)
    expect(created.maxRows).toBe(500)
    expect(created.timeoutSeconds).toBe(1800)
  })

  it('returns null when getting a job that does not exist', () => {
    expect(queries.getJobById('nonexistent-id')).toBeNull()
  })

  it('lists all jobs', () => {
    queries.insertJob({ ...sampleJobInput, name: 'Job A' })
    queries.insertJob({ ...sampleJobInput, name: 'Job B' })

    const all = queries.getAllJobs()

    expect(all).toHaveLength(2)
    const names = all.map((j) => j.name)
    expect(names).toContain('Job A')
    expect(names).toContain('Job B')
  })

  it('returns an empty list when no jobs exist', () => {
    expect(queries.getAllJobs()).toEqual([])
  })

  it('updates a job and persists the changes', () => {
    const created = queries.insertJob(sampleJobInput)

    queries.updateJob(created.id, {
      name: 'Updated Job',
      sql: 'SELECT * FROM users LIMIT 10',
      columnMapping: { email: 'recipient_email' },
      requiredVariables: ['recipient_email'],
      schedule: '0 0 * * *',
    })

    const fetched = queries.getJobById(created.id)
    expect(fetched!.name).toBe('Updated Job')
    expect(fetched!.sql).toBe('SELECT * FROM users LIMIT 10')
    expect(fetched!.columnMapping).toEqual({ email: 'recipient_email' })
    expect(fetched!.requiredVariables).toEqual(['recipient_email'])
    expect(fetched!.schedule).toBe('0 0 * * *')
  })

  it('throws when updating a job that does not exist', () => {
    expect(() => {
      queries.updateJob('nonexistent', { name: 'Nope' })
    }).toThrow('Job not found: nonexistent')
  })

  it('soft-deletes a job so it no longer appears in get or list', () => {
    const job = queries.insertJob(sampleJobInput)

    queries.deleteJob(job.id)

    expect(queries.getJobById(job.id)).toBeNull()
    expect(queries.getAllJobs()).toHaveLength(0)
  })

  it('only hides deleted jobs — others remain visible', () => {
    queries.insertJob({ ...sampleJobInput, name: 'Keep' })
    const toDelete = queries.insertJob({ ...sampleJobInput, name: 'Remove' })

    queries.deleteJob(toDelete.id)

    const all = queries.getAllJobs()
    expect(all).toHaveLength(1)
    expect(all[0]!.name).toBe('Keep')
  })

  it('does not throw when deleting a nonexistent job', () => {
    expect(() => queries.deleteJob('nonexistent')).not.toThrow()
  })
})
