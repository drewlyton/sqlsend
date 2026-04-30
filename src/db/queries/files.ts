import { mkdirSync, appendFileSync, existsSync, statSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// ---------------------------------------------------------------------------
// NDJSON file utilities for run results
// ---------------------------------------------------------------------------

/** Base directory for run result files. */
const DATA_DIR = process.env.SQLSEND_DATA_DIR || './data'

/** A single row result written to the NDJSON file. */
export type RowResult = {
  rowIndex: number
  recipientId: string
  status: 'sent' | 'failed' | 'skipped'
  error: string | null
  providerMessageId: string | null
}

/**
 * Get the results file path for a run.
 */
export function getRunResultsPath(runId: string): string {
  return join(DATA_DIR, 'runs', runId, 'results.ndjson')
}

/**
 * Ensure the run directory exists.
 */
export function ensureRunDir(runId: string): void {
  const dir = dirname(getRunResultsPath(runId))
  mkdirSync(dir, { recursive: true })
}

/**
 * Append one or more row results to the run's NDJSON file.
 * Creates the file and parent directories if they don't exist.
 */
export function appendRowResults(runId: string, results: RowResult[]): void {
  if (results.length === 0) return

  ensureRunDir(runId)
  const filePath = getRunResultsPath(runId)
  const lines = results.map((r) => JSON.stringify(r)).join('\n') + '\n'
  appendFileSync(filePath, lines, 'utf-8')
}

/** Status filter for reading results. */
export type RowStatusFilter = 'sent' | 'failed' | 'skipped'

/**
 * Read a paginated slice of row results from the NDJSON file.
 * Optionally filters by status before applying pagination.
 * Returns parsed RowResult objects and the total count after filtering.
 */
export function readResultsPage(
  filePath: string,
  offset: number,
  limit: number,
  statusFilter?: RowStatusFilter,
): { results: RowResult[]; filteredTotal: number } {
  if (!existsSync(filePath)) return { results: [], filteredTotal: 0 }

  const content = readFileSync(filePath, 'utf-8')
  const lines = content.split('\n').filter((line) => line.trim() !== '')

  let parsed = lines.map((line) => JSON.parse(line) as RowResult)

  // Apply status filter if provided
  if (statusFilter) {
    parsed = parsed.filter((row) => row.status === statusFilter)
  }

  return {
    results: parsed.slice(offset, offset + limit),
    filteredTotal: parsed.length,
  }
}

/**
 * Count total lines in an NDJSON file.
 */
export function countResultLines(filePath: string): number {
  if (!existsSync(filePath)) return 0

  const content = readFileSync(filePath, 'utf-8')
  return content.split('\n').filter((line) => line.trim() !== '').length
}

/**
 * Get file size in bytes. Returns 0 if file doesn't exist.
 */
export function getFileSize(filePath: string): number {
  if (!existsSync(filePath)) return 0
  return statSync(filePath).size
}

