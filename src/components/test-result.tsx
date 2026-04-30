import { CheckCircle, XCircle } from 'lucide-react'

interface TestResultProps {
  result: { success: boolean; latencyMs?: number; error?: string } | null
  /** Error thrown by the mutation itself (network error, etc.). */
  mutationError?: Error | null
}

/**
 * Renders the test connection/provider result: success with latency or
 * failure with error message. Returns null when there's nothing to show.
 */
export function TestResult({ result, mutationError }: TestResultProps) {
  if (mutationError) {
    return (
      <div className="flex items-center gap-2 text-sm">
        <XCircle className="h-4 w-4 text-destructive" />
        <span className="text-destructive">
          {mutationError instanceof Error
            ? mutationError.message
            : 'Test failed'}
        </span>
      </div>
    )
  }

  if (!result) return null

  if (result.success) {
    return (
      <div className="flex items-center gap-2 text-sm">
        <CheckCircle className="h-4 w-4 text-success" />
        <span className="text-success">
          Connected ({result.latencyMs}ms)
        </span>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2 text-sm">
      <XCircle className="h-4 w-4 text-destructive" />
      <span className="text-destructive">{result.error}</span>
    </div>
  )
}
