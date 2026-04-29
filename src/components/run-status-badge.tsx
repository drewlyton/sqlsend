import type { SerializableRun } from '#/functions/runs.functions'

type RunStatusBadgeProps = {
  status: SerializableRun['status']
  sendFailed?: number
}

const statusConfig: Record<
  string,
  { label: string; className: string }
> = {
  pending: {
    label: 'Pending',
    className: 'bg-gray-100 text-gray-700',
  },
  running: {
    label: 'Running',
    className: 'bg-blue-100 text-blue-700',
  },
  completed: {
    label: 'Completed',
    className: 'bg-green-100 text-green-700',
  },
  failed: {
    label: 'Failed',
    className: 'bg-red-100 text-red-700',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'bg-yellow-100 text-yellow-700',
  },
}

/**
 * Status badge for a run. Shows yellow for completed-with-failures.
 */
export function RunStatusBadge({ status, sendFailed = 0 }: RunStatusBadgeProps) {
  // Special case: completed but with failures → yellow warning badge
  const isPartialFailure = status === 'completed' && sendFailed > 0

  const config = isPartialFailure
    ? { label: 'Completed with errors', className: 'bg-yellow-100 text-yellow-700' }
    : statusConfig[status] ?? statusConfig.pending!

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${config.className}`}
    >
      {status === 'running' && (
        <span className="mr-1.5 h-2 w-2 animate-pulse rounded-full bg-blue-500" />
      )}
      {config.label}
    </span>
  )
}
