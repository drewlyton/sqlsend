import { CheckCircle, XCircle, Circle } from 'lucide-react'
import type { SerializableDryRunResult } from '#/functions/jobs.functions'

interface ReadinessChecklistProps {
  result: SerializableDryRunResult | null
}

type CheckStatus = 'pass' | 'fail' | 'pending'

interface CheckItem {
  status: CheckStatus
  label: string
}

/**
 * Compact readiness checklist derived from the last dry-run result.
 * Shows what's needed before a send: dry run performed, query valid,
 * all variables mapped.
 */
export function ReadinessChecklist({ result }: ReadinessChecklistProps) {
  const checks = getChecks(result)
  const allPass = checks.every((c) => c.status === 'pass')

  return (
    <div
      className={`rounded-lg border px-4 py-3 ${
        allPass
          ? 'border-success/30 bg-success/5'
          : 'border-border bg-card'
      }`}
    >
      {allPass ? (
        <div className="flex items-center gap-2 text-sm text-success">
          <CheckCircle className="h-4 w-4 shrink-0" />
          <span>
            Ready to send &mdash; {result!.rowCount.toLocaleString()}{' '}
            {result!.rowCount === 1 ? 'recipient' : 'recipients'}, all
            variables mapped
          </span>
        </div>
      ) : (
        <ul className="space-y-1.5">
          {checks.map((check) => (
            <li key={check.label} className="flex items-start gap-2 text-sm">
              <CheckIcon status={check.status} />
              <span
                className={
                  check.status === 'fail'
                    ? 'text-destructive'
                    : check.status === 'pass'
                      ? 'text-foreground'
                      : 'text-muted-foreground'
                }
              >
                {check.label}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function CheckIcon({ status }: { status: CheckStatus }) {
  if (status === 'pass') {
    return <CheckCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
  }
  if (status === 'fail') {
    return <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
  }
  return <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
}

function getChecks(result: SerializableDryRunResult | null): CheckItem[] {
  // No dry run yet
  if (!result) {
    return [
      { status: 'fail', label: 'No dry run on record' },
      { status: 'pending', label: 'Query not yet validated' },
      { status: 'pending', label: 'Variable mapping not yet checked' },
    ]
  }

  // Dry run had a query error
  if (result.error) {
    return [
      {
        status: 'fail',
        label: `Query error: ${result.error}`,
      },
      { status: 'pending', label: 'Variable mapping not yet checked' },
    ]
  }

  const checks: CheckItem[] = []

  // Query executes
  checks.push({
    status: 'pass',
    label: `Dry run complete \u2014 ${result.rowCount.toLocaleString()} ${result.rowCount === 1 ? 'row' : 'rows'} returned`,
  })

  // Variables mapped
  if (result.valid) {
    const varCount = result.requiredVariables.length
    checks.push({
      status: 'pass',
      label:
        varCount === 0
          ? 'No variables required'
          : `All ${varCount} ${varCount === 1 ? 'variable' : 'variables'} mapped`,
    })
  } else {
    checks.push({
      status: 'fail',
      label: `Missing: ${result.missingVariables.join(', ')}`,
    })
  }

  return checks
}
