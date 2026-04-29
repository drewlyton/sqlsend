import { CheckCircle, XCircle, AlertTriangle } from 'lucide-react'
import { ResultsTable } from '#/components/results-table'
import type { SerializableDryRunResult } from '#/functions/jobs.functions'

type DryRunBannerProps = {
  result: SerializableDryRunResult | null
}

/**
 * Renders a dry-run result as a color-coded banner:
 * - null → gray "No dry-run results yet"
 * - error → red error box
 * - valid → green "Ready to send"
 * - invalid → red with missing variables listed
 * - unmapped columns → yellow informational (shown alongside green or red)
 *
 * Also renders sample rows if available.
 */
export function DryRunBanner({ result }: DryRunBannerProps) {
  if (!result) {
    return (
      <p className="text-sm text-gray-500">
        No dry-run results yet.
      </p>
    )
  }

  if (result.error) {
    return (
      <div className="rounded border border-red-200 bg-red-50 px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-medium text-red-700">
          <XCircle className="h-4 w-4" />
          Dry-run error
        </div>
        <p className="mt-1 text-sm text-red-600">{result.error}</p>
      </div>
    )
  }

  const hasUnmapped = result.unmappedColumns.length > 0

  return (
    <div className="space-y-3">
      {/* Status banner */}
      {result.valid ? (
        <div className="rounded border border-green-200 bg-green-50 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-medium text-green-700">
            <CheckCircle className="h-4 w-4" />
            All variables mapped. Ready to send.
          </div>
        </div>
      ) : (
        <div className="rounded border border-red-200 bg-red-50 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-medium text-red-700">
            <XCircle className="h-4 w-4" />
            Missing variables:{' '}
            <span className="font-mono">
              {result.missingVariables.join(', ')}
            </span>
          </div>
          <p className="mt-1 text-sm text-red-600">
            These template variables have no mapped query column.
          </p>
        </div>
      )}

      {/* Unmapped columns warning */}
      {hasUnmapped && (
        <div className="rounded border border-yellow-200 bg-yellow-50 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-medium text-yellow-700">
            <AlertTriangle className="h-4 w-4" />
            Unmapped columns:{' '}
            <span className="font-mono">
              {result.unmappedColumns.join(', ')}
            </span>
          </div>
          <p className="mt-1 text-sm text-yellow-600">
            These query columns are not used by the template (informational).
          </p>
        </div>
      )}

      {/* Sample rows */}
      {result.sampleRows.length > 0 && result.queryColumns.length > 0 && (
        <div>
          <h4 className="text-sm font-medium text-gray-700">
            Sample rows ({result.rowCount} total)
          </h4>
          <div className="mt-2">
            <ResultsTable
              columns={result.queryColumns}
              rows={result.sampleRows}
            />
          </div>
        </div>
      )}
    </div>
  )
}
