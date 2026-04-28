import type { ColumnSchema } from '#/connectors/types'
import type { TemplateVariable } from '#/providers/types'

// ---------------------------------------------------------------------------
// Dry-run types
// ---------------------------------------------------------------------------

export type DryRunResult = {
  valid: boolean
  queryColumns: ColumnSchema[]
  requiredVariables: TemplateVariable[]
  missingVariables: string[]
  unmappedColumns: string[]
  sampleRows: Record<string, unknown>[]
  rowCount: number
  error?: string
}

// ---------------------------------------------------------------------------
// Query preview types
// ---------------------------------------------------------------------------

export type QueryPreview = {
  columns: ColumnSchema[]
  rows: Record<string, unknown>[]
  rowCount: number
  durationMs: number
  /** Surfaced in UI as cost estimate for BQ. */
  bytesProcessed?: number
  error?: string
}
