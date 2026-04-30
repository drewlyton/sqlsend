import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { listJobs } from '#/functions/jobs.functions'
import { listConnections } from '#/functions/connections.functions'
import { listProviders } from '#/functions/providers.functions'
import { getNextRunTime } from '#/components/schedule-picker'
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
      <PageHeader title="Pipelines">
        <Button nativeButton={false} render={<Link to="/jobs/new" />}>New Pipeline</Button>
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
              <TableHead>Data Source</TableHead>
              <TableHead>Email Sender</TableHead>
              <TableHead>Schedule</TableHead>
              <TableHead>Next Run</TableHead>
              <TableHead>Created</TableHead>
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
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs">{job.schedule}</span>
                      {!job.enabled && (
                        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                          Paused
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">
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
                  ) : (
                    <span className="text-muted-foreground/50">&mdash;</span>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {new Date(job.createdAt).toLocaleDateString()}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
