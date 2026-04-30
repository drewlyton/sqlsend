import { Loader2, RefreshCw } from 'lucide-react'
import { ResultsTable } from '#/components/results-table'
import { formatBytes } from '#/lib/format'
import type { QueryPreviewResult } from '#/functions/connections.functions'
import type { UseMutationResult } from '@tanstack/react-query'
import { Button } from '#/components/ui/button'

interface QueryPreviewProps {
  /** The preview mutation result object. */
  preview: UseMutationResult<QueryPreviewResult, Error, string>
  /** Current SQL value (passed to re-run). */
  sql: string
  /** Whether re-run should be disabled. */
  canRerun: boolean
}

/**
 * Renders the 3-tier query preview display:
 * 1. Loading spinner
 * 2. Error (mutation error or response error)
 * 3. Success table with metadata
 */
export function QueryPreview({ preview, sql, canRerun }: QueryPreviewProps) {
  const previewData = preview.data as QueryPreviewResult | undefined

  return (
    <>
      {preview.isPending && (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" />
          Running preview...
        </span>
      )}

      {preview.isError && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {preview.error instanceof Error
            ? preview.error.message
            : 'Preview failed'}
        </div>
      )}

      {previewData && 'error' in previewData && previewData.error && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {previewData.error}
        </div>
      )}

      {previewData && 'columns' in previewData && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>
              {previewData.rowCount} rows, {previewData.durationMs}ms
              {previewData.bytesProcessed !== undefined &&
                `, ${formatBytes(previewData.bytesProcessed)} scanned`}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => preview.mutate(sql)}
              disabled={!canRerun || preview.isPending}
              title="Re-run preview"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>
          <ResultsTable
            columns={previewData.columns}
            rows={previewData.rows}
          />
        </div>
      )}
    </>
  )
}
