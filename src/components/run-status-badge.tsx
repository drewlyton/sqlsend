import { Badge } from '#/components/ui/badge'
import { cn } from '#/lib/cn'
import type { SerializableRun } from '#/functions/runs.functions'

type RunStatusBadgeProps = {
  status: SerializableRun['status']
  sendFailed?: number
}

const statusConfig: Record<
  string,
  { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline'; className?: string }
> = {
  pending: {
    label: 'Pending',
    variant: 'secondary',
  },
  running: {
    label: 'Running',
    variant: 'default',
  },
  completed: {
    label: 'Completed',
    variant: 'outline',
    className: 'border-success/30 text-success',
  },
  failed: {
    label: 'Failed',
    variant: 'destructive',
  },
  cancelled: {
    label: 'Cancelled',
    variant: 'outline',
    className: 'border-warning/30 text-warning',
  },
}

/**
 * Status badge for a run. Shows amber for completed-with-failures.
 */
export function RunStatusBadge({ status, sendFailed = 0 }: RunStatusBadgeProps) {
  const isPartialFailure = status === 'completed' && sendFailed > 0

  const config = isPartialFailure
    ? { label: 'Completed with errors', variant: 'outline' as const, className: 'border-warning/30 text-warning' }
    : statusConfig[status] ?? statusConfig.pending!

  return (
    <Badge variant={config.variant} className={cn(config.className)}>
      {status === 'running' && (
        <span className="mr-0.5 h-2 w-2 animate-pulse rounded-full bg-primary" />
      )}
      {config.label}
    </Badge>
  )
}
