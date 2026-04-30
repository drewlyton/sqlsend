import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  getJob,
  updateJobFn,
  dryRunJobFn,
  deleteJobFn,
} from '#/functions/jobs.functions'
import { listConnections } from '#/functions/connections.functions'
import { listProviders } from '#/functions/providers.functions'
import { triggerJobFn, listRunsFn } from '#/functions/runs.functions'
import { DryRunBanner } from '#/components/dry-run-banner'
import { RunStatusBadge } from '#/components/run-status-badge'
import { ScheduleDisplay } from '#/components/schedule-picker'
import { BackLink } from '#/components/layout/back-link'
import { PageHeader } from '#/components/layout/page-header'
import { DetailGrid } from '#/components/layout/detail-grid'
import { DeleteConfirmation } from '#/components/delete-confirmation'
import { RunConfirmation } from '#/components/run-confirmation'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '#/components/ui/tabs'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '#/components/ui/dropdown-menu'
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from '#/components/ui/table'
import {
  Loader2,
  Pencil,
  RefreshCw,
  Play,
  Power,
  MoreVertical,
} from 'lucide-react'

import type { SerializableRun } from '#/functions/runs.functions'
import type { SerializableDryRunResult } from '#/functions/jobs.functions'

export const Route = createFileRoute('/jobs/$id')({
  loader: async ({ context, params }) => {
    await Promise.all([
      context.queryClient.ensureQueryData({
        queryKey: ['jobs', params.id],
        queryFn: () => getJob({ data: { id: params.id } }),
      }),
      context.queryClient.ensureQueryData({
        queryKey: ['connections'],
        queryFn: () => listConnections(),
      }),
      context.queryClient.ensureQueryData({
        queryKey: ['providers'],
        queryFn: () => listProviders(),
      }),
      context.queryClient.ensureQueryData({
        queryKey: ['jobs', params.id, 'runs'],
        queryFn: () => listRunsFn({ data: { jobId: params.id } }),
      }),
    ])
  },
  component: JobDetail,
})

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

function JobDetail() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { data: job } = useQuery({
    queryKey: ['jobs', id],
    queryFn: () => getJob({ data: { id } }),
  })

  const { data: connections = [] } = useQuery({
    queryKey: ['connections'],
    queryFn: () => listConnections(),
  })

  const { data: providers = [] } = useQuery({
    queryKey: ['providers'],
    queryFn: () => listProviders(),
  })

  const { data: recentRuns = [] } = useQuery({
    queryKey: ['jobs', id, 'runs'],
    queryFn: () => listRunsFn({ data: { jobId: id } }),
  })

  const triggerMutation = useMutation({
    mutationFn: () => triggerJobFn({ data: { jobId: id } }),
    onSuccess: async (run) => {
      await queryClient.invalidateQueries({ queryKey: ['jobs', id, 'runs'] })
      navigate({ to: '/jobs/$id/runs/$runId', params: { id, runId: run.id } })
    },
  })

  const dryRunMutation = useMutation({
    mutationFn: () => dryRunJobFn({ data: { id } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['jobs', id] })
    },
  })

  const toggleEnabledMutation = useMutation({
    mutationFn: (enabled: boolean) =>
      updateJobFn({ data: { id, enabled } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['jobs', id] })
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => deleteJobFn({ data: { id } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      navigate({ to: '/' })
    },
  })

  if (!job) {
    return (
      <div className="text-center text-muted-foreground">
        <h2 className="text-2xl font-bold text-foreground">
          Pipeline not found
        </h2>
        <p className="mt-2 text-sm">
          The pipeline you're looking for doesn't exist.
        </p>
      </div>
    )
  }

  const connectionName =
    connections.find((c) => c.id === job.connectionId)?.name ??
    'Unknown data connection'
  const providerName =
    providers.find((p) => p.id === job.providerId)?.name ?? 'Unknown email provider'

  const dryRunResult = dryRunMutation.data ?? job.lastDryRunResult

  const scheduleSummary = job.schedule
    ? `${job.schedule}${!job.enabled ? ' (paused)' : ''}`
    : 'Manual only'

  return (
    <div>
      <BackLink to="/" label="Back to Pipelines" />

      <PageHeader
        title={job.name}
        subtitle={`${connectionName} \u00b7 ${providerName} \u00b7 ${scheduleSummary}`}
      >
        <Badge variant={job.enabled ? 'default' : 'secondary'}>
          {job.enabled ? 'Enabled' : 'Disabled'}
        </Badge>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon">
                <MoreVertical className="h-4 w-4" />
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onClick={() => navigate({ to: '/jobs/$id/edit', params: { id } })}
            >
              <Pencil className="h-4 w-4" />
              Edit Pipeline
            </DropdownMenuItem>
            {job.schedule && (
              <DropdownMenuItem
                onClick={() => toggleEnabledMutation.mutate(!job.enabled)}
                disabled={toggleEnabledMutation.isPending}
              >
                <Power className="h-4 w-4" />
                {job.enabled ? 'Disable Schedule' : 'Enable Schedule'}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <RunConfirmation
          jobId={id}
          templateId={job.templateId}
          onConfirm={() => triggerMutation.mutate()}
          isPending={triggerMutation.isPending}
          trigger={
            <Button>
              <Play className="h-4 w-4" data-icon="inline-start" />
              Run Now
            </Button>
          }
        />
      </PageHeader>

      <Tabs defaultValue="runs">
        <TabsList>
          <TabsTrigger value="runs">Runs</TabsTrigger>
          <TabsTrigger value="config">Configuration</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>

        <TabsContent value="runs">
          <RunsTab jobId={id} runs={recentRuns} />
        </TabsContent>

        <TabsContent value="config">
          <ConfigTab
            job={job}
            dryRunResult={dryRunResult}
            dryRunMutation={dryRunMutation}
          />
        </TabsContent>

        <TabsContent value="settings">
          <SettingsTab
            job={job}
            toggleEnabledMutation={toggleEnabledMutation}
            deleteMutation={deleteMutation}
            onNavigateEdit={() =>
              navigate({ to: '/jobs/$id/edit', params: { id } })
            }
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Runs tab
// ---------------------------------------------------------------------------

function RunsTab({
  jobId,
  runs,
}: {
  jobId: string
  runs: SerializableRun[]
}) {
  const navigate = useNavigate()

  if (runs.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No runs yet. Click "Run Now" to trigger a manual run.
      </p>
    )
  }

  return (
    <div className="rounded-lg border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Status</TableHead>
            <TableHead>Trigger</TableHead>
            <TableHead>Sent</TableHead>
            <TableHead>Failed</TableHead>
            <TableHead>Created</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {runs.slice(0, 10).map((run) => (
             <TableRow
              key={run.id}
              className="cursor-pointer hover:bg-muted/50"
              onClick={() =>
                navigate({
                  to: '/jobs/$id/runs/$runId',
                  params: { id: jobId, runId: run.id },
                })
              }
            >
              <TableCell>
                <RunStatusBadge
                  status={run.status}
                  sendFailed={run.sendFailed}
                />
              </TableCell>
              <TableCell className="capitalize">{run.trigger}</TableCell>
              <TableCell>{run.sendSucceeded}</TableCell>
              <TableCell>{run.sendFailed}</TableCell>
              <TableCell className="text-muted-foreground">
                {new Date(run.createdAt).toLocaleString()}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Configuration tab
// ---------------------------------------------------------------------------

function ConfigTab({
  job,
  dryRunResult,
  dryRunMutation,
}: {
  job: {
    sql: string
    columnMapping: Record<string, string>
    requiredVariables: string[]
    maxRows: number
    timeoutSeconds: number
    createdAt: Date
  }
  dryRunResult: SerializableDryRunResult | null
  dryRunMutation: {
    mutate: () => void
    isPending: boolean
    isError: boolean
    error: Error | null
  }
}) {
  return (
    <div className="space-y-8">
      {/* Dry-Run */}
      <section>
        <div className="flex items-center gap-3">
          <h3 className="text-lg font-semibold text-foreground">
            Dry-Run Result
          </h3>
          <Button
            variant="outline"
            size="sm"
            onClick={() => dryRunMutation.mutate()}
            disabled={dryRunMutation.isPending}
          >
            {dryRunMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" data-icon="inline-start" />
            ) : (
              <RefreshCw className="h-4 w-4" data-icon="inline-start" />
            )}
            Re-run
          </Button>
        </div>

        {dryRunMutation.isError && (
          <div className="mt-3 rounded border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {dryRunMutation.error instanceof Error
              ? dryRunMutation.error.message
              : 'Dry-run failed'}
          </div>
        )}

        <div className="mt-4">
          <DryRunBanner result={dryRunResult ?? null} />
        </div>
      </section>

      {/* SQL Query */}
      <section>
        <h3 className="text-sm font-medium text-muted-foreground">
          SQL Query
        </h3>
        <pre className="mt-2 overflow-x-auto rounded border border-border bg-muted p-3 font-mono text-xs">
          {job.sql}
        </pre>
      </section>

      {/* Column Mapping */}
      {Object.keys(job.columnMapping).length > 0 && (
        <section>
          <h3 className="text-sm font-medium text-muted-foreground">
            Column Mapping
          </h3>
          <div className="mt-2 rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Query Column</TableHead>
                  <TableHead>Template Variable</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {Object.entries(job.columnMapping).map(
                  ([column, variable]) => (
                    <TableRow key={column}>
                      <TableCell className="font-mono text-xs">
                        {column}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {String(variable)}
                      </TableCell>
                    </TableRow>
                  ),
                )}
              </TableBody>
            </Table>
          </div>
        </section>
      )}

      {/* Required Variables */}
      {job.requiredVariables.length > 0 && (
        <section>
          <h3 className="text-sm font-medium text-muted-foreground">
            Required Variables
          </h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {job.requiredVariables.map((name) => (
              <Badge key={name} variant="secondary">
                {name}
              </Badge>
            ))}
          </div>
        </section>
      )}

      {/* Details */}
      <section>
        <h3 className="text-sm font-medium text-muted-foreground">Details</h3>
        <div className="mt-2">
          <DetailGrid
            items={[
              { label: 'Max Rows', value: job.maxRows.toLocaleString() },
              { label: 'Timeout', value: `${job.timeoutSeconds}s` },
              {
                label: 'Created',
                value: new Date(job.createdAt).toLocaleDateString(),
              },
            ]}
          />
        </div>
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Settings tab
// ---------------------------------------------------------------------------

function SettingsTab({
  job,
  toggleEnabledMutation,
  deleteMutation,
  onNavigateEdit,
}: {
  job: {
    schedule: string | null
    enabled: boolean
  }
  toggleEnabledMutation: {
    mutate: (enabled: boolean) => void
    isPending: boolean
  }
  deleteMutation: {
    mutate: () => void
    isPending: boolean
  }
  onNavigateEdit: () => void
}) {
  return (
    <div className="space-y-8">
      {/* Schedule */}
      {job.schedule && (
        <section>
          <h3 className="text-sm font-medium text-muted-foreground">
            Schedule
          </h3>
          <div className="mt-2">
            <ScheduleDisplay
              expression={job.schedule}
              enabled={job.enabled}
              nextRunCount={3}
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => toggleEnabledMutation.mutate(!job.enabled)}
            disabled={toggleEnabledMutation.isPending}
          >
            {toggleEnabledMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" data-icon="inline-start" />
            ) : (
              <Power className="h-4 w-4" data-icon="inline-start" />
            )}
            {job.enabled ? 'Disable Schedule' : 'Enable Schedule'}
          </Button>
        </section>
      )}

      {/* Edit */}
      <section>
        <h3 className="text-sm font-medium text-muted-foreground">
          Edit Pipeline
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Change the SQL query, column mapping, template, or schedule.
        </p>
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={onNavigateEdit}
        >
          <Pencil className="h-4 w-4" data-icon="inline-start" />
          Edit Pipeline
        </Button>
      </section>

      {/* Danger zone */}
      <section className="rounded-lg border border-destructive/30 p-4">
        <h3 className="text-sm font-medium text-destructive">Danger Zone</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Permanently delete this pipeline and all its run history.
        </p>
        <div className="mt-3">
          <DeleteConfirmation
            onConfirm={() => deleteMutation.mutate()}
            isPending={deleteMutation.isPending}
            title="Delete Pipeline"
            description="Are you sure? This action cannot be undone. This will permanently delete this pipeline and all its run history."
            triggerLabel="Delete Pipeline"
          />
        </div>
      </section>
    </div>
  )
}
