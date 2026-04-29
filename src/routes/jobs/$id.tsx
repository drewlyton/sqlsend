import { useState } from 'react'
import { createFileRoute, useNavigate, Link } from '@tanstack/react-router'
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
import { Loader2, Pencil, Trash2, RefreshCw, Play, Power } from 'lucide-react'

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

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)

  const toggleEnabledMutation = useMutation({
    mutationFn: (enabled: boolean) =>
      updateJobFn({ data: { id, enabled } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['jobs', id] })
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
    },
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

  const deleteMutation = useMutation({
    mutationFn: () => deleteJobFn({ data: { id } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      navigate({ to: '/jobs' })
    },
  })

  if (!job) {
    return (
      <div className="text-center text-gray-500">
        <h2 className="text-2xl font-bold">Job not found</h2>
        <p className="mt-2 text-sm">
          The job you're looking for doesn't exist.
        </p>
      </div>
    )
  }

  const connectionName =
    connections.find((c) => c.id === job.connectionId)?.name ??
    'Unknown connection'
  const providerName =
    providers.find((p) => p.id === job.providerId)?.name ?? 'Unknown provider'

  // Use the mutation result if available (just re-ran), otherwise use stored
  const dryRunResult = dryRunMutation.data ?? job.lastDryRunResult

  return (
    <div>
      {/* Header */}
      <div className="flex items-center gap-3">
        <h2 className="text-2xl font-bold">{job.name}</h2>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
            job.enabled
              ? 'bg-green-100 text-green-700'
              : 'bg-gray-100 text-gray-500'
          }`}
        >
          {job.enabled ? 'Enabled' : 'Disabled'}
        </span>
        {job.schedule && (
          <button
            type="button"
            onClick={() => toggleEnabledMutation.mutate(!job.enabled)}
            disabled={toggleEnabledMutation.isPending}
            className={`rounded p-1.5 ${
              job.enabled
                ? 'text-green-600 hover:bg-green-50 hover:text-green-700'
                : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600'
            } disabled:opacity-50`}
            title={job.enabled ? 'Disable schedule' : 'Enable schedule'}
          >
            {toggleEnabledMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Power className="h-4 w-4" />
            )}
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            navigate({ to: '/jobs/$id/edit', params: { id } })
          }
          className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          title="Edit job"
        >
          <Pencil className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setShowDeleteConfirm(true)}
          className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600"
          title="Delete job"
        >
          <Trash2 className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => triggerMutation.mutate()}
          disabled={triggerMutation.isPending}
          className="ml-auto flex items-center gap-2 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {triggerMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          Run Now
        </button>
      </div>

      {/* Config details */}
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="font-medium text-gray-500">Connection</dt>
          <dd className="mt-0.5">{connectionName}</dd>
        </div>
        <div>
          <dt className="font-medium text-gray-500">Provider</dt>
          <dd className="mt-0.5">{providerName}</dd>
        </div>
        <div>
          <dt className="font-medium text-gray-500">Template ID</dt>
          <dd className="mt-0.5 font-mono text-xs">{job.templateId}</dd>
        </div>
        <div>
          <dt className="font-medium text-gray-500">Schedule</dt>
          <dd className="mt-0.5">
            {job.schedule ? (
              <ScheduleDisplay
                expression={job.schedule}
                enabled={job.enabled}
                nextRunCount={3}
              />
            ) : (
              <span className="text-sm text-gray-400">Manual only</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="font-medium text-gray-500">Max Rows</dt>
          <dd className="mt-0.5">{job.maxRows.toLocaleString()}</dd>
        </div>
        <div>
          <dt className="font-medium text-gray-500">Timeout</dt>
          <dd className="mt-0.5">{job.timeoutSeconds}s</dd>
        </div>
        <div>
          <dt className="font-medium text-gray-500">Created</dt>
          <dd className="mt-0.5">
            {new Date(job.createdAt).toLocaleDateString()}
          </dd>
        </div>
      </dl>

      {/* SQL */}
      <div className="mt-6">
        <h3 className="text-sm font-medium text-gray-500">SQL Query</h3>
        <pre className="mt-2 overflow-x-auto rounded border border-gray-200 bg-gray-50 p-3 font-mono text-xs">
          {job.sql}
        </pre>
      </div>

      {/* Column Mapping */}
      {Object.keys(job.columnMapping).length > 0 && (
        <div className="mt-6">
          <h3 className="text-sm font-medium text-gray-500">Column Mapping</h3>
          <div className="mt-2 overflow-x-auto rounded border border-gray-200">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="px-3 py-2 font-medium text-gray-700">
                    Query Column
                  </th>
                  <th className="px-3 py-2 font-medium text-gray-700">
                    Template Variable
                  </th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(job.columnMapping).map(
                  ([column, variable]) => (
                    <tr
                      key={column}
                      className="border-b border-gray-100"
                    >
                      <td className="px-3 py-2 font-mono text-xs">
                        {column}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">
                        {String(variable)}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Required Variables */}
      {job.requiredVariables.length > 0 && (
        <div className="mt-6">
          <h3 className="text-sm font-medium text-gray-500">
            Required Variables
          </h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {job.requiredVariables.map((name) => (
              <span
                key={name}
                className="rounded-full bg-blue-50 px-3 py-1 text-sm text-blue-700"
              >
                {name}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Dry-Run Result */}
      <div className="mt-8">
        <div className="flex items-center gap-3">
          <h3 className="text-lg font-semibold">Dry-Run Result</h3>
          <button
            type="button"
            onClick={() => dryRunMutation.mutate()}
            disabled={dryRunMutation.isPending}
            className="flex items-center gap-2 rounded border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {dryRunMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Re-run
          </button>
        </div>

        {dryRunMutation.isError && (
          <div className="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {dryRunMutation.error instanceof Error
              ? dryRunMutation.error.message
              : 'Dry-run failed'}
          </div>
        )}

        <div className="mt-4">
          <DryRunBanner result={dryRunResult ?? null} />
        </div>
      </div>

      {/* Recent Runs */}
      <div className="mt-8">
        <h3 className="text-lg font-semibold">Recent Runs</h3>
        {recentRuns.length === 0 ? (
          <p className="mt-2 text-sm text-gray-500">
            No runs yet. Click "Run Now" to trigger a manual run.
          </p>
        ) : (
          <div className="mt-2 overflow-x-auto rounded border border-gray-200">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="px-3 py-2 font-medium text-gray-700">
                    Status
                  </th>
                  <th className="px-3 py-2 font-medium text-gray-700">
                    Trigger
                  </th>
                  <th className="px-3 py-2 font-medium text-gray-700">
                    Sent
                  </th>
                  <th className="px-3 py-2 font-medium text-gray-700">
                    Failed
                  </th>
                  <th className="px-3 py-2 font-medium text-gray-700">
                    Created
                  </th>
                </tr>
              </thead>
              <tbody>
                {recentRuns.slice(0, 10).map((run) => (
                  <tr key={run.id} className="border-b border-gray-100">
                    <td className="px-3 py-2">
                      <Link
                        to="/jobs/$id/runs/$runId"
                        params={{ id, runId: run.id }}
                        className="hover:underline"
                      >
                        <RunStatusBadge
                          status={run.status}
                          sendFailed={run.sendFailed}
                        />
                      </Link>
                    </td>
                    <td className="px-3 py-2 capitalize">{run.trigger}</td>
                    <td className="px-3 py-2">{run.sendSucceeded}</td>
                    <td className="px-3 py-2">{run.sendFailed}</td>
                    <td className="px-3 py-2 text-gray-500">
                      {new Date(run.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Delete confirmation */}
      {showDeleteConfirm && (
        <div className="mt-6 rounded border border-red-200 bg-red-50 p-4">
          <p className="text-sm text-red-700">
            Are you sure you want to delete this job? This action cannot be
            undone.
          </p>
          <div className="mt-3 flex gap-3">
            <button
              type="button"
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
              className="flex items-center gap-2 rounded bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
            >
              {deleteMutation.isPending && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              Delete
            </button>
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(false)}
              className="rounded border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
