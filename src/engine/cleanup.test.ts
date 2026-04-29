import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock dependencies
vi.mock('#/db/queries/runs', () => ({
  getExpiredResultFiles: vi.fn(),
  deleteResultFileRecord: vi.fn(),
}))

vi.mock('node:fs', () => ({
  unlinkSync: vi.fn(),
  existsSync: vi.fn(),
  rmSync: vi.fn(),
}))

import { runCleanup } from './cleanup'
import { getExpiredResultFiles, deleteResultFileRecord } from '#/db/queries/runs'
import { unlinkSync, existsSync, rmSync } from 'node:fs'

const mockGetExpiredFiles = vi.mocked(getExpiredResultFiles)
const mockDeleteRecord = vi.mocked(deleteResultFileRecord)
const mockUnlinkSync = vi.mocked(unlinkSync)
const mockExistsSync = vi.mocked(existsSync)

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('runCleanup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('does nothing when no expired files', () => {
    mockGetExpiredFiles.mockReturnValue([])

    runCleanup()

    expect(mockGetExpiredFiles).toHaveBeenCalledWith(30, 5)
    expect(mockUnlinkSync).not.toHaveBeenCalled()
    expect(mockDeleteRecord).not.toHaveBeenCalled()
  })

  it('deletes expired result files and DB records', () => {
    mockGetExpiredFiles.mockReturnValue([
      { runId: 'run-old-1', filePath: './data/runs/run-old-1/results.ndjson', sizeBytes: 1024 },
      { runId: 'run-old-2', filePath: './data/runs/run-old-2/results.ndjson', sizeBytes: 2048 },
    ])
    mockExistsSync.mockReturnValue(true)

    runCleanup()

    expect(mockUnlinkSync).toHaveBeenCalledTimes(2)
    expect(mockUnlinkSync).toHaveBeenCalledWith('./data/runs/run-old-1/results.ndjson')
    expect(mockUnlinkSync).toHaveBeenCalledWith('./data/runs/run-old-2/results.ndjson')

    expect(mockDeleteRecord).toHaveBeenCalledTimes(2)
    expect(mockDeleteRecord).toHaveBeenCalledWith('run-old-1')
    expect(mockDeleteRecord).toHaveBeenCalledWith('run-old-2')
  })

  it('skips deletion when file does not exist on disk', () => {
    mockGetExpiredFiles.mockReturnValue([
      { runId: 'run-gone', filePath: './data/runs/run-gone/results.ndjson', sizeBytes: 512 },
    ])
    mockExistsSync.mockReturnValue(false)

    runCleanup()

    // File doesn't exist, but we still clean up the DB record
    expect(mockUnlinkSync).not.toHaveBeenCalled()
    expect(mockDeleteRecord).toHaveBeenCalledWith('run-gone')
  })

  it('continues cleanup when a single file deletion fails', () => {
    mockGetExpiredFiles.mockReturnValue([
      { runId: 'run-fail', filePath: './data/runs/run-fail/results.ndjson', sizeBytes: 100 },
      { runId: 'run-ok', filePath: './data/runs/run-ok/results.ndjson', sizeBytes: 200 },
    ])
    mockExistsSync.mockReturnValue(true)
    mockUnlinkSync
      .mockImplementationOnce(() => { throw new Error('Permission denied') })
      .mockImplementationOnce(() => {})

    runCleanup()

    // First fails entirely (unlink throws before deleteRecord)
    // Second succeeds
    expect(mockDeleteRecord).toHaveBeenCalledTimes(1)
    expect(mockDeleteRecord).toHaveBeenCalledWith('run-ok')
  })

  it('uses SQLSEND_RETENTION_DAYS env var', () => {
    const origEnv = process.env.SQLSEND_RETENTION_DAYS
    process.env.SQLSEND_RETENTION_DAYS = '7'
    mockGetExpiredFiles.mockReturnValue([])

    runCleanup()

    expect(mockGetExpiredFiles).toHaveBeenCalledWith(7, 5)

    process.env.SQLSEND_RETENTION_DAYS = origEnv
  })
})
