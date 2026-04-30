import { CheckCircle, XCircle, AlertTriangle } from 'lucide-react'
import { Alert, AlertTitle, AlertDescription } from '#/components/ui/alert'
import { ResultsTable } from '#/components/results-table'
import type { SerializableDryRunResult } from '#/functions/jobs.functions'

type DryRunBannerProps = {
  result: SerializableDryRunResult | null
}

/**
 * Renders a dry-run result as a color-coded banner:
 * - null: muted "No dry-run results yet"
 * - error: destructive alert
 * - valid: green alert "Ready to send"
 * - invalid: destructive alert with missing variables
 * - unmapped columns: amber informational warning
 */
export function DryRunBanner({ result }: DryRunBannerProps) {
  if (!result) {
    return (
      <p className="text-sm text-muted-foreground">
        No dry-run results yet.
      </p>
    )
  }

  if (result.error) {
    return (
      <Alert variant="destructive">
        <XCircle />
        <AlertTitle>Dry-run error</AlertTitle>
        <AlertDescription>{result.error}</AlertDescription>
      </Alert>
    )
  }

  const hasUnmapped = result.unmappedColumns.length > 0

  return (
    <div className="space-y-3">
      {result.valid ? (
        <Alert className="border-success/30 text-success">
          <CheckCircle />
          <AlertTitle>All variables mapped. Ready to send.</AlertTitle>
        </Alert>
      ) : (
        <Alert variant="destructive">
          <XCircle />
          <AlertTitle>
            Missing variables:{' '}
            <span className="font-mono">
              {result.missingVariables.join(', ')}
            </span>
          </AlertTitle>
          <AlertDescription>
            These template variables have no mapped query column.
          </AlertDescription>
        </Alert>
      )}

      {hasUnmapped && (
        <Alert className="border-warning/30 text-warning">
          <AlertTriangle />
          <AlertTitle>
            Unmapped columns:{' '}
            <span className="font-mono">
              {result.unmappedColumns.join(', ')}
            </span>
          </AlertTitle>
          <AlertDescription>
            These query columns are not used by the template (informational).
          </AlertDescription>
        </Alert>
      )}

      {result.sampleRows.length > 0 && result.queryColumns.length > 0 && (
        <div>
          <h4 className="text-sm font-medium text-foreground">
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
