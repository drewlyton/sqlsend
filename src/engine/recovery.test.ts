import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock the DB queries before importing the module under test
vi.mock('#/db/queries/runs', () => ({
  getStuckRuns: vi.fn(),
  updateRunStatus: vi.fn(),
}))

vi.mock('#/db/queries/jobs', () => ({
  getJobById: vi.fn(),
}))

vi.mock('./retry', () => ({
  isRetryEligible: vi.fn(),
  queueRetry: vi.fn(),
}))

import { recoverStuckRuns } from './recovery'
import { getStuckRuns, updateRunStatus } from '#/db/queries/runs'
import { getJobById } from '#/db/queries/jobs'
import { isRetryEligible, queueRetry } from './retry'

const mockGetStuckRuns = vi.mocked(getStuckRuns)
const mockUpdateRunStatus = vi.mocked(updateRunStatus)
const mockGetJobById = vi.mocked(getJobById)
const mockIsRetryEligible = vi.mocked(isRetryEligible)
const mockQueueRetry = vi.mocked(queueRetry)

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('recoverStuckRuns', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Default: updateRunStatus returns the run back (for retry checking)
    mockUpdateRunStatus.mockImplementation((id, status) => ({
      id,
      jobId: 'job-1',
      status,
      trigger: 'manual' as const,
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
    }))
  })

  it('does nothing when there are no stuck runs', () => {
    mockGetStuckRuns.mockReturnValue([])

    recoverStuckRuns()

    expect(mockGetStuckRuns).toHaveBeenCalledOnce()
    expect(mockUpdateRunStatus).not.toHaveBeenCalled()
  })

  it('marks all stuck runs as failed', () => {
    const stuckRuns = [
      { id: 'run-1', jobId: 'job-1', status: 'running' as const },
      { id: 'run-2', jobId: 'job-2', status: 'running' as const },
    ]
    mockGetStuckRuns.mockReturnValue(stuckRuns as any)
    mockGetJobById.mockReturnValue(null) // No job = no retry

    recoverStuckRuns()

    expect(mockUpdateRunStatus).toHaveBeenCalledTimes(2)
    expect(mockUpdateRunStatus).toHaveBeenCalledWith('run-1', 'failed', {
      error: 'Process restarted during execution',
    })
    expect(mockUpdateRunStatus).toHaveBeenCalledWith('run-2', 'failed', {
      error: 'Process restarted during execution',
    })
  })

  it('queues retry for eligible stuck runs', () => {
    mockGetStuckRuns.mockReturnValue([
      { id: 'run-1', jobId: 'job-1', status: 'running', attempts: 0 },
    ] as any)

    const failedRun = {
      id: 'run-1',
      jobId: 'job-1',
      status: 'failed' as const,
      attempts: 0,
    }
    mockUpdateRunStatus.mockReturnValue(failedRun as any)
    mockGetJobById.mockReturnValue({ id: 'job-1', maxRetries: 3 } as any)
    mockIsRetryEligible.mockReturnValue(true)

    recoverStuckRuns()

    expect(mockUpdateRunStatus).toHaveBeenCalledWith('run-1', 'failed', {
      error: 'Process restarted during execution',
    })
    expect(mockIsRetryEligible).toHaveBeenCalledWith(failedRun, { id: 'job-1', maxRetries: 3 })
    expect(mockQueueRetry).toHaveBeenCalledWith('run-1', 0)
  })

  it('does not retry when max retries exhausted', () => {
    mockGetStuckRuns.mockReturnValue([
      { id: 'run-1', jobId: 'job-1', status: 'running', attempts: 3 },
    ] as any)

    const failedRun = {
      id: 'run-1',
      jobId: 'job-1',
      status: 'failed' as const,
      attempts: 3,
    }
    mockUpdateRunStatus.mockReturnValue(failedRun as any)
    mockGetJobById.mockReturnValue({ id: 'job-1', maxRetries: 3 } as any)
    mockIsRetryEligible.mockReturnValue(false)

    recoverStuckRuns()

    expect(mockUpdateRunStatus).toHaveBeenCalledOnce()
    expect(mockQueueRetry).not.toHaveBeenCalled()
  })

  it('does not retry when job no longer exists', () => {
    mockGetStuckRuns.mockReturnValue([
      { id: 'run-1', jobId: 'job-deleted', status: 'running' },
    ] as any)
    mockGetJobById.mockReturnValue(null)

    recoverStuckRuns()

    expect(mockUpdateRunStatus).toHaveBeenCalledOnce()
    expect(mockQueueRetry).not.toHaveBeenCalled()
  })
})
