import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { listJobs } from '#/functions/jobs.functions'
import { listConnections } from '#/functions/connections.functions'
import { listProviders } from '#/functions/providers.functions'
import { getNextRunTime, describeCron } from '#/components/schedule-picker'
import { Zap, Plus, Database, Send, Clock, CalendarClock } from 'lucide-react'
import { PageHeader } from '#/components/layout/page-header'
import { EmptyState } from '#/components/layout/empty-state'
import { Button } from '#/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'

export const Route = createFileRoute('/')({
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData({
        queryKey: ['jobs'],
        queryFn: () => listJobs(),
      }),
      context.queryClient.ensureQueryData({
        queryKey: ['connections'],
        queryFn: () => listConnections(),
      }),
      context.queryClient.ensureQueryData({
        queryKey: ['providers'],
        queryFn: () => listProviders(),
      }),
    ])
  },
  component: JobsList,
})

function JobsList() {
  const navigate = useNavigate()

  const { data: jobs = [] } = useQuery({
    queryKey: ['jobs'],
    queryFn: () => listJobs(),
  })

  const { data: connections = [] } = useQuery({
    queryKey: ['connections'],
    queryFn: () => listConnections(),
  })

  const { data: providers = [] } = useQuery({
    queryKey: ['providers'],
    queryFn: () => listProviders(),
  })

  const connectionMap = new Map(connections.map((c) => [c.id, c.name]))
  const providerMap = new Map(providers.map((p) => [p.id, p.name]))

  return (
    <div>
      <PageHeader title={<><Zap className="inline h-5 w-5 text-muted-foreground" /> Pipelines</>}>
        <Button nativeButton={false} render={<Link to="/jobs/new" />}>
          <Plus data-icon="inline-start" />
          New Pipeline
        </Button>
      </PageHeader>

      {jobs.length === 0 ? (
        <EmptyState
          title="No pipelines yet."
          description="Create your first pipeline to start sending."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead><Database className="inline h-3.5 w-3.5 text-muted-foreground" /> Data Source</TableHead>
              <TableHead><Send className="inline h-3.5 w-3.5 text-muted-foreground" /> Email Sender</TableHead>
              <TableHead><Clock className="inline h-3.5 w-3.5 text-muted-foreground" /> Schedule</TableHead>
              <TableHead><CalendarClock className="inline h-3.5 w-3.5 text-muted-foreground" /> Next Run</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {jobs.map((job) => (
              <TableRow
                key={job.id}
                className="cursor-pointer hover:bg-muted/50"
                onClick={() =>
                  navigate({ to: '/jobs/$id', params: { id: job.id } })
                }
              >
                <TableCell className="font-medium text-primary">
                  {job.name}
                </TableCell>
                <TableCell>
                  {connectionMap.get(job.connectionId) ?? (
                    <span className="text-muted-foreground">Unknown</span>
                  )}
                </TableCell>
                <TableCell>
                  {providerMap.get(job.providerId) ?? (
                    <span className="text-muted-foreground">Unknown</span>
                  )}
                </TableCell>
                <TableCell>
                  {job.schedule ? (
                    <span className="text-sm">{describeCron(job.schedule)}</span>
                  ) : (
                    <span className="text-sm text-muted-foreground">
                      Manual
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {job.schedule && job.enabled ? (
                    (() => {
                      const next = getNextRunTime(job.schedule)
                      return next
                        ? next.toLocaleString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                          })
                        : '\u2014'
                    })()
                  ) : job.schedule && !job.enabled ? (
                    <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      Paused
                    </span>
                  ) : (
                    <span className="text-muted-foreground/50">&mdash;</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
