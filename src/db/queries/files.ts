import {
  mkdirSync,
  appendFileSync,
  existsSync,
  statSync,
  openSync,
  writeSync,
  closeSync,
  createReadStream,
} from 'node:fs'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { dirname, join } from 'node:path'
import type { ColumnSchema } from '#/connectors/types'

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

// ---------------------------------------------------------------------------
// CSV file utilities for audience snapshots
// ---------------------------------------------------------------------------

/**
 * Get the audience CSV file path for a run.
 */
export function getAudienceCsvPath(runId: string): string {
  return join(DATA_DIR, 'runs', runId, 'audience.csv')
}

/**
 * Escape a single CSV field value according to RFC 4180.
 * Wraps in double quotes if the value contains commas, double quotes, or newlines.
 */
function escapeCsvField(value: unknown): string {
  if (value === null || value === undefined) return ''

  const str = typeof value === 'object' ? JSON.stringify(value) : String(value)

  // Wrap in quotes if it contains comma, double quote, or newline
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`
  }

  return str
}

/**
 * Write the audience query results as a CSV file for a given run.
 * Uses streaming line-by-line writes to avoid building the entire CSV
 * in memory (important for 100K+ rows).
 *
 * @param runId - The run ID (used to determine the output directory)
 * @param columns - Column schemas from the warehouse query
 * @param rows - Row data from the warehouse query
 */
export function writeAudienceCsv(
  runId: string,
  columns: ColumnSchema[],
  rows: Record<string, unknown>[],
): void {
  if (rows.length === 0) return

  ensureRunDir(runId)
  const filePath = getAudienceCsvPath(runId)

  const fd = openSync(filePath, 'w')
  try {
    // Header row
    writeSync(fd, columns.map((col) => escapeCsvField(col.name)).join(',') + '\n')

    // Data rows — one write per row to avoid building a huge string
    for (const row of rows) {
      writeSync(fd, columns.map((col) => escapeCsvField(row[col.name])).join(',') + '\n')
    }
  } finally {
    closeSync(fd)
  }
}

// ---------------------------------------------------------------------------
// Row file utilities — NDJSON storage for disk-backed row processing
// ---------------------------------------------------------------------------

/**
 * Get the rows file path for a run.
 * This file stores the raw query result rows as NDJSON (one JSON object per line).
 * Line N corresponds to row index N.
 */
export function getRowsFilePath(runId: string): string {
  return join(DATA_DIR, 'runs', runId, 'rows.ndjson')
}

/**
 * Write query result rows to an NDJSON file for a given run.
 * Uses streaming line-by-line writes to avoid building the entire file
 * content as one string in memory.
 *
 * After this call, the caller can release the in-memory rows array
 * and read rows back from disk in batches via `readRowsInBatches()`.
 */
export function writeRowsFile(
  runId: string,
  rows: Record<string, unknown>[],
): void {
  if (rows.length === 0) return

  ensureRunDir(runId)
  const filePath = getRowsFilePath(runId)

  const fd = openSync(filePath, 'w')
  try {
    for (const row of rows) {
      writeSync(fd, JSON.stringify(row) + '\n')
    }
  } finally {
    closeSync(fd)
  }
}

/**
 * Count total data lines in the rows NDJSON file.
 * Returns 0 if the file doesn't exist.
 */
export function countRowsFileLines(filePath: string): number {
  return countResultLines(filePath)
}

/** A batch of rows read from the rows file. */
export type RowBatch = {
  /** Parsed row objects. */
  rows: Record<string, unknown>[]
  /** The row index of the first row in this batch. */
  startIndex: number
}

/**
 * Async generator that reads rows from an NDJSON file in batches.
 * Only keeps `batchSize` rows in memory at a time.
 *
 * Uses Node readline + createReadStream for efficient sequential reading.
 */
export async function* readRowsInBatches(
  filePath: string,
  batchSize: number,
): AsyncGenerator<RowBatch> {
  if (!existsSync(filePath)) return

  const fileStream = createReadStream(filePath, { encoding: 'utf-8' })
  const rl = createInterface({ input: fileStream, crlfDelay: Infinity })

  let batch: Record<string, unknown>[] = []
  let lineIndex = 0
  let batchStartIndex = 0

  for await (const line of rl) {
    if (line.trim() === '') {
      lineIndex++
      continue
    }

    batch.push(JSON.parse(line) as Record<string, unknown>)
    lineIndex++

    if (batch.length >= batchSize) {
      yield { rows: batch, startIndex: batchStartIndex }
      batchStartIndex = lineIndex
      batch = []
    }
  }

  // Yield any remaining rows in the last partial batch
  if (batch.length > 0) {
    yield { rows: batch, startIndex: batchStartIndex }
  }
}

// ---------------------------------------------------------------------------
// Resume utilities — load already-processed row indices from results file
// ---------------------------------------------------------------------------

/** Counters restored from a partial results file for resuming a run. */
export type ResumeStats = {
  indices: Set<number>
  sendAttempted: number
  sendSucceeded: number
  sendFailed: number
  sendSkipped: number
}

/**
 * Load the set of already-processed row indices from an existing results
 * NDJSON file. Used to skip rows that were already sent/failed/skipped
 * on a previous attempt of the same run.
 *
 * Returns an empty set if no results file exists.
 */
export function loadProcessedIndices(runId: string): ResumeStats {
  const filePath = getRunResultsPath(runId)

  const empty: ResumeStats = {
    indices: new Set(),
    sendAttempted: 0,
    sendSucceeded: 0,
    sendFailed: 0,
    sendSkipped: 0,
  }

  if (!existsSync(filePath)) return empty

  const content = readFileSync(filePath, 'utf-8')
  const lines = content.split('\n').filter((l) => l.trim() !== '')

  if (lines.length === 0) return empty

  const indices = new Set<number>()
  let sendAttempted = 0
  let sendSucceeded = 0
  let sendFailed = 0
  let sendSkipped = 0

  for (const line of lines) {
    const result = JSON.parse(line) as RowResult
    indices.add(result.rowIndex)
    sendAttempted++
    if (result.status === 'sent') sendSucceeded++
    else if (result.status === 'failed') sendFailed++
    else if (result.status === 'skipped') sendSkipped++
  }

  return { indices, sendAttempted, sendSucceeded, sendFailed, sendSkipped }
}

// ---------------------------------------------------------------------------
// Run event log — structured NDJSON event stream for live log UI
// ---------------------------------------------------------------------------

/** A structured event emitted by the runner during execution. */
export type RunEvent = {
  timestamp: string
  level: 'info' | 'success' | 'error' | 'warn'
  phase: 'system' | 'query' | 'validate' | 'send' | 'finalize'
  message: string
}

/** Response type for reading run events with cursor-based pagination. */
export type RunEventsResponse = {
  events: RunEvent[]
  /** Line count after reading — pass this as `afterLine` on the next poll. */
  nextCursor: number
}

/**
 * Get the events file path for a run.
 */
export function getRunEventsPath(runId: string): string {
  return join(DATA_DIR, 'runs', runId, 'events.ndjson')
}

/**
 * Append a structured event to the run's event log.
 * Creates the file and parent directories if they don't exist.
 */
export function appendRunEvent(runId: string, event: RunEvent): void {
  ensureRunDir(runId)
  const filePath = getRunEventsPath(runId)
  appendFileSync(filePath, JSON.stringify(event) + '\n', 'utf-8')
}

/**
 * Read run events, optionally starting after a given line number (cursor).
 * Used for incremental polling: the client sends the cursor from the last
 * response and only receives new events.
 *
 * @param runId - The run ID
 * @param afterLine - Skip this many lines from the start (0 = read all)
 */
export function readRunEvents(
  runId: string,
  afterLine = 0,
): RunEventsResponse {
  const filePath = getRunEventsPath(runId)

  if (!existsSync(filePath)) {
    return { events: [], nextCursor: 0 }
  }

  const content = readFileSync(filePath, 'utf-8')
  const lines = content.split('\n').filter((l) => l.trim() !== '')

  // Return only lines after the cursor
  const newLines = lines.slice(afterLine)
  const events = newLines.map((line) => JSON.parse(line) as RunEvent)

  return {
    events,
    nextCursor: lines.length,
  }
}
