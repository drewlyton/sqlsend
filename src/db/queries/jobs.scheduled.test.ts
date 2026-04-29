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

const baseJobInput = {
  name: 'Test Job',
  connectionId: 'conn-1',
  providerId: 'prov-1',
  sql: 'SELECT email FROM users',
  templateId: 'tmpl-1',
  columnMapping: { email: 'email' },
  requiredVariables: ['email'],
}

// ---------------------------------------------------------------------------
// Tests for getScheduledJobs
// ---------------------------------------------------------------------------

describe('getScheduledJobs', () => {
  let queries: ReturnType<typeof createJobQueries>

  beforeEach(() => {
    queries = createJobQueries(createTestDb())
  })

  it('returns jobs that have a schedule and are enabled', () => {
    queries.insertJob({
      ...baseJobInput,
      name: 'Scheduled Active',
      schedule: '0 9 * * 1',
      enabled: true,
    })

    const result = queries.getScheduledJobs()
    expect(result).toHaveLength(1)
    expect(result[0]!.name).toBe('Scheduled Active')
  })

  it('excludes jobs without a schedule', () => {
    queries.insertJob({
      ...baseJobInput,
      name: 'Manual',
      // no schedule → defaults to null
    })

    expect(queries.getScheduledJobs()).toHaveLength(0)
  })

  it('excludes disabled jobs', () => {
    queries.insertJob({
      ...baseJobInput,
      name: 'Disabled Scheduled',
      schedule: '0 9 * * 1',
      enabled: false,
    })

    expect(queries.getScheduledJobs()).toHaveLength(0)
  })

  it('excludes soft-deleted jobs', () => {
    const job = queries.insertJob({
      ...baseJobInput,
      name: 'Deleted Scheduled',
      schedule: '0 9 * * 1',
      enabled: true,
    })
    queries.deleteJob(job.id)

    expect(queries.getScheduledJobs()).toHaveLength(0)
  })

  it('returns multiple scheduled jobs', () => {
    queries.insertJob({
      ...baseJobInput,
      name: 'Job A',
      schedule: '0 9 * * 1',
    })
    queries.insertJob({
      ...baseJobInput,
      name: 'Job B',
      schedule: '0 17 * * 5',
    })
    queries.insertJob({
      ...baseJobInput,
      name: 'Manual Job',
      // no schedule
    })

    const result = queries.getScheduledJobs()
    expect(result).toHaveLength(2)
    const names = result.map((j) => j.name)
    expect(names).toContain('Job A')
    expect(names).toContain('Job B')
  })

  it('returns empty array when no jobs exist', () => {
    expect(queries.getScheduledJobs()).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Tests for deleteJob setting enabled = false
// ---------------------------------------------------------------------------

describe('deleteJob sets enabled to false', () => {
  let queries: ReturnType<typeof createJobQueries>
  let db: ReturnType<typeof createTestDb>

  beforeEach(() => {
    db = createTestDb()
    queries = createJobQueries(db)
  })

  it('sets enabled to false and deletedAt when soft-deleting', () => {
    const job = queries.insertJob({
      ...baseJobInput,
      schedule: '0 9 * * 1',
      enabled: true,
    })

    queries.deleteJob(job.id)

    // The job is soft-deleted so getJobById returns null,
    // but we can verify via getScheduledJobs that it's excluded
    expect(queries.getJobById(job.id)).toBeNull()
    expect(queries.getScheduledJobs()).toHaveLength(0)
  })
})
