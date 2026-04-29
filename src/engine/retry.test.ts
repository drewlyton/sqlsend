import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Mock the DB queries before importing the module under test
vi.mock('#/db/queries/runs', () => ({
  updateRunStatus: vi.fn(),
}))

import { isRetryEligible, calculateBackoffMs, queueRetry } from './retry'
import { updateRunStatus } from '#/db/queries/runs'
import type { Run } from '#/db/queries/runs'
import type { Job } from '#/db/queries/jobs'

const mockUpdateRunStatus = vi.mocked(updateRunStatus)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRun(overrides: Partial<Run> = {}): Run {
  return {
    id: 'run-1',
    jobId: 'job-1',
    status: 'failed',
    trigger: 'manual',
    rowCount: null,
    sendAttempted: 0,
    sendSucceeded: 0,
    sendFailed: 0,
    error: null,
    attempts: 0,
    nextRetryAt: null,
    startedAt: null,
    completedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }
}

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 'job-1',
    name: 'Test Job',
    connectionId: 'conn-1',
    providerId: 'prov-1',
    sql: 'SELECT 1',
    templateId: 'tmpl-1',
    columnMapping: {},
    requiredVariables: [],
    schedule: null,
    enabled: true,
    maxRetries: 3,
    maxRows: 10000,
    timeoutSeconds: 3600,
    lastDryRunResult: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    ...overrides,
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('isRetryEligible', () => {
  it('returns true when attempts < maxRetries', () => {
    const run = makeRun({ attempts: 0 })
    const job = makeJob({ maxRetries: 3 })
    expect(isRetryEligible(run, job)).toBe(true)
  })

  it('returns true for intermediate attempts', () => {
    const run = makeRun({ attempts: 2 })
    const job = makeJob({ maxRetries: 3 })
    expect(isRetryEligible(run, job)).toBe(true)
  })

  it('returns false when attempts >= maxRetries', () => {
    const run = makeRun({ attempts: 3 })
    const job = makeJob({ maxRetries: 3 })
    expect(isRetryEligible(run, job)).toBe(false)
  })

  it('returns false when maxRetries is 0', () => {
    const run = makeRun({ attempts: 0 })
    const job = makeJob({ maxRetries: 0 })
    expect(isRetryEligible(run, job)).toBe(false)
  })
})

describe('calculateBackoffMs', () => {
  it('returns 30s for first retry (attempts=0)', () => {
    expect(calculateBackoffMs(0)).toBe(30_000)
  })

  it('returns 60s for second retry (attempts=1)', () => {
    expect(calculateBackoffMs(1)).toBe(60_000)
  })

  it('returns 2min for third retry (attempts=2)', () => {
    expect(calculateBackoffMs(2)).toBe(120_000)
  })

  it('returns 4min for fourth retry (attempts=3)', () => {
    expect(calculateBackoffMs(3)).toBe(240_000)
  })

  it('returns 8min for fifth retry (attempts=4)', () => {
    expect(calculateBackoffMs(4)).toBe(480_000)
  })

  it('caps at 15min for large attempt counts', () => {
    expect(calculateBackoffMs(5)).toBe(15 * 60 * 1000) // 960s > 900s cap
    expect(calculateBackoffMs(10)).toBe(15 * 60 * 1000)
    expect(calculateBackoffMs(100)).toBe(15 * 60 * 1000)
  })
})

describe('queueRetry', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2024-01-15T12:00:00Z'))
  })

  it('sets run to pending with incremented attempts and backoff', () => {
    queueRetry('run-1', 0)

    expect(mockUpdateRunStatus).toHaveBeenCalledOnce()
    expect(mockUpdateRunStatus).toHaveBeenCalledWith('run-1', 'pending', {
      attempts: 1,
      nextRetryAt: new Date('2024-01-15T12:00:30Z'), // +30s
    })
  })

  it('uses exponential backoff for subsequent attempts', () => {
    queueRetry('run-2', 2)

    expect(mockUpdateRunStatus).toHaveBeenCalledWith('run-2', 'pending', {
      attempts: 3,
      nextRetryAt: new Date('2024-01-15T12:02:00Z'), // +2min
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })
})
