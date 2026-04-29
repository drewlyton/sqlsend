import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Mock DB queries before importing scheduler
vi.mock('#/db/queries/jobs', () => ({
  getScheduledJobs: vi.fn(),
  getJobById: vi.fn(),
}))

vi.mock('#/db/queries/runs', () => ({
  insertRun: vi.fn(),
}))

import {
  initScheduler,
  syncSchedule,
  removeSchedule,
  stopScheduler,
  getActiveScheduleCount,
} from './scheduler'
import { getScheduledJobs, getJobById } from '#/db/queries/jobs'
import { insertRun } from '#/db/queries/runs'
import type { Job } from '#/db/queries/jobs'

const mockGetScheduledJobs = vi.mocked(getScheduledJobs)
const mockGetJobById = vi.mocked(getJobById)
const mockInsertRun = vi.mocked(insertRun)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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
    schedule: '* * * * *', // every minute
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

describe('scheduler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    stopScheduler() // Ensure clean state
  })

  afterEach(() => {
    stopScheduler() // Clean up cron instances
  })

  describe('initScheduler', () => {
    it('loads scheduled jobs and creates cron instances', () => {
      mockGetScheduledJobs.mockReturnValue([
        makeJob({ id: 'job-1', schedule: '0 9 * * 1' }),
        makeJob({ id: 'job-2', schedule: '0 17 * * 5' }),
      ])

      initScheduler()

      expect(mockGetScheduledJobs).toHaveBeenCalledOnce()
      expect(getActiveScheduleCount()).toBe(2)
    })

    it('handles empty scheduled jobs list', () => {
      mockGetScheduledJobs.mockReturnValue([])

      initScheduler()

      expect(getActiveScheduleCount()).toBe(0)
    })

    it('skips jobs with invalid cron expressions', () => {
      mockGetScheduledJobs.mockReturnValue([
        makeJob({ id: 'job-good', schedule: '0 9 * * 1' }),
        makeJob({ id: 'job-bad', schedule: 'not-a-cron' }),
      ])

      initScheduler()

      // The valid one should be registered, the invalid one skipped
      expect(getActiveScheduleCount()).toBe(1)
    })
  })

  describe('syncSchedule', () => {
    it('creates a cron for an enabled job with a schedule', () => {
      mockGetJobById.mockReturnValue(
        makeJob({ id: 'job-1', schedule: '0 9 * * 1', enabled: true }),
      )

      syncSchedule('job-1')

      expect(getActiveScheduleCount()).toBe(1)
    })

    it('removes the cron when job is disabled', () => {
      // First, set up a schedule
      mockGetJobById.mockReturnValue(
        makeJob({ id: 'job-1', schedule: '0 9 * * 1', enabled: true }),
      )
      syncSchedule('job-1')
      expect(getActiveScheduleCount()).toBe(1)

      // Now disable
      mockGetJobById.mockReturnValue(
        makeJob({ id: 'job-1', schedule: '0 9 * * 1', enabled: false }),
      )
      syncSchedule('job-1')

      expect(getActiveScheduleCount()).toBe(0)
    })

    it('removes the cron when schedule is cleared', () => {
      // Set up a schedule
      mockGetJobById.mockReturnValue(
        makeJob({ id: 'job-1', schedule: '0 9 * * 1', enabled: true }),
      )
      syncSchedule('job-1')
      expect(getActiveScheduleCount()).toBe(1)

      // Clear schedule
      mockGetJobById.mockReturnValue(
        makeJob({ id: 'job-1', schedule: null, enabled: true }),
      )
      syncSchedule('job-1')

      expect(getActiveScheduleCount()).toBe(0)
    })

    it('replaces old cron when schedule is updated', () => {
      // Create initial schedule
      mockGetJobById.mockReturnValue(
        makeJob({ id: 'job-1', schedule: '0 9 * * 1', enabled: true }),
      )
      syncSchedule('job-1')
      expect(getActiveScheduleCount()).toBe(1)

      // Update to new schedule
      mockGetJobById.mockReturnValue(
        makeJob({ id: 'job-1', schedule: '0 17 * * 5', enabled: true }),
      )
      syncSchedule('job-1')

      expect(getActiveScheduleCount()).toBe(1)
    })

    it('handles non-existent job gracefully', () => {
      mockGetJobById.mockReturnValue(null)

      syncSchedule('nonexistent')

      expect(getActiveScheduleCount()).toBe(0)
    })
  })

  describe('removeSchedule', () => {
    it('stops and removes a cron for a job', () => {
      mockGetJobById.mockReturnValue(
        makeJob({ id: 'job-1', schedule: '0 9 * * 1', enabled: true }),
      )
      syncSchedule('job-1')
      expect(getActiveScheduleCount()).toBe(1)

      removeSchedule('job-1')

      expect(getActiveScheduleCount()).toBe(0)
    })

    it('does nothing for a job with no active schedule', () => {
      removeSchedule('nonexistent')
      expect(getActiveScheduleCount()).toBe(0)
    })
  })

  describe('stopScheduler', () => {
    it('stops all active schedules', () => {
      mockGetScheduledJobs.mockReturnValue([
        makeJob({ id: 'job-1', schedule: '0 9 * * 1' }),
        makeJob({ id: 'job-2', schedule: '0 17 * * 5' }),
      ])
      initScheduler()
      expect(getActiveScheduleCount()).toBe(2)

      stopScheduler()

      expect(getActiveScheduleCount()).toBe(0)
    })
  })
})
