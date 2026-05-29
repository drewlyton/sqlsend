import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock dependencies
vi.mock('#/db/queries/runs', () => ({
  getExpiredResultFiles: vi.fn(),
  deleteResultFileRecord: vi.fn(),
  getExpiredAudienceFiles: vi.fn(),
  deleteAudienceFileRecord: vi.fn(),
}))

vi.mock('#/db/queries/files', () => ({
  getRowsFilePath: vi.fn((runId: string) => `./data/runs/${runId}/rows.ndjson`),
  getRunEventsPath: vi.fn((runId: string) => `./data/runs/${runId}/events.ndjson`),
}))

vi.mock('node:fs', () => ({
  unlinkSync: vi.fn(),
  existsSync: vi.fn(),
  rmSync: vi.fn(),
}))

import { runCleanup } from './cleanup'
import {
  getExpiredResultFiles,
  deleteResultFileRecord,
  getExpiredAudienceFiles,
  deleteAudienceFileRecord,
} from '#/db/queries/runs'
import { unlinkSync, existsSync, rmSync } from 'node:fs'

const mockGetExpiredFiles = vi.mocked(getExpiredResultFiles)
const mockDeleteRecord = vi.mocked(deleteResultFileRecord)
const mockGetExpiredAudienceFiles = vi.mocked(getExpiredAudienceFiles)
const mockDeleteAudienceRecord = vi.mocked(deleteAudienceFileRecord)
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
    mockGetExpiredAudienceFiles.mockReturnValue([])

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
    mockGetExpiredAudienceFiles.mockReturnValue([])
    mockExistsSync.mockReturnValue(true)

    runCleanup()

    // 2 result files + 2 rows files (one per run directory cleanup)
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
    mockGetExpiredAudienceFiles.mockReturnValue([])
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
    mockGetExpiredAudienceFiles.mockReturnValue([])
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
    mockGetExpiredAudienceFiles.mockReturnValue([])

    runCleanup()

    expect(mockGetExpiredFiles).toHaveBeenCalledWith(7, 5)

    process.env.SQLSEND_RETENTION_DAYS = origEnv
  })
})
