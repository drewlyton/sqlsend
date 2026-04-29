import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock the DB queries before importing the module under test
vi.mock('#/db/queries/runs', () => ({
  getStuckRuns: vi.fn(),
  updateRunStatus: vi.fn(),
}))

import { recoverStuckRuns } from './recovery'
import { getStuckRuns, updateRunStatus } from '#/db/queries/runs'

const mockGetStuckRuns = vi.mocked(getStuckRuns)
const mockUpdateRunStatus = vi.mocked(updateRunStatus)

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('recoverStuckRuns', () => {
  beforeEach(() => {
    vi.clearAllMocks()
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

    recoverStuckRuns()

    expect(mockUpdateRunStatus).toHaveBeenCalledTimes(2)
    expect(mockUpdateRunStatus).toHaveBeenCalledWith('run-1', 'failed', {
      error: 'Process restarted during execution',
    })
    expect(mockUpdateRunStatus).toHaveBeenCalledWith('run-2', 'failed', {
      error: 'Process restarted during execution',
    })
  })

  it('handles a single stuck run', () => {
    mockGetStuckRuns.mockReturnValue([
      { id: 'run-solo', jobId: 'job-1', status: 'running' as const },
    ] as any)

    recoverStuckRuns()

    expect(mockUpdateRunStatus).toHaveBeenCalledOnce()
    expect(mockUpdateRunStatus).toHaveBeenCalledWith('run-solo', 'failed', {
      error: 'Process restarted during execution',
    })
  })
})
