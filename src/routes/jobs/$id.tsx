import { useState, useRef, useEffect } from 'react'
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
import {
  Loader2,
  Pencil,
  Trash2,
  RefreshCw,
  Play,
  Power,
  ChevronLeft,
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
// Types
// ---------------------------------------------------------------------------

type Tab = 'runs' | 'config' | 'settings'

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

function JobDetail() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState<Tab>('runs')
  const [showMenu, setShowMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  // Close menu on outside click
  useEffect(() => {
    if (!showMenu) return
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [showMenu])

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
      <div className="text-center text-gray-500">
        <h2 className="text-2xl font-bold">Pipeline not found</h2>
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
      {/* Back link */}
      <Link
        to="/"
        className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        <ChevronLeft className="h-4 w-4" />
        Back to Pipelines
      </Link>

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

        {/* Quick actions menu */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setShowMenu((v) => !v)}
            className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
            title="Quick actions"
          >
            <MoreVertical className="h-4 w-4" />
          </button>

          {showMenu && (
            <div className="absolute left-0 top-full z-10 mt-1 w-48 rounded-md border border-gray-200 bg-white py-1 shadow-lg">
              <button
                type="button"
                onClick={() => {
                  navigate({ to: '/jobs/$id/edit', params: { id } })
                  setShowMenu(false)
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
              >
                <Pencil className="h-4 w-4 text-gray-400" />
                Edit Pipeline
              </button>
              {job.schedule && (
                <button
                  type="button"
                  onClick={() => {
                    toggleEnabledMutation.mutate(!job.enabled)
                    setShowMenu(false)
                  }}
                  disabled={toggleEnabledMutation.isPending}
                  className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  <Power className="h-4 w-4 text-gray-400" />
                  {job.enabled ? 'Disable Schedule' : 'Enable Schedule'}
                </button>
              )}
            </div>
          )}
        </div>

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

      {/* Subtitle */}
      <p className="mt-1 text-sm text-gray-500">
        {connectionName} &middot; {providerName} &middot; {scheduleSummary}
      </p>

      {/* Tabs */}
      <div className="mt-6 flex gap-1 rounded-lg border border-gray-200 bg-gray-50 p-1">
        {(
          [
            { value: 'runs' as const, label: 'Runs' },
            { value: 'config' as const, label: 'Configuration' },
            { value: 'settings' as const, label: 'Settings' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.value}
            type="button"
            onClick={() => setActiveTab(tab.value)}
            className={`rounded-md px-4 py-2 text-sm font-medium transition-colors ${
              activeTab === tab.value
                ? 'bg-white text-gray-900 shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="mt-6">
        {activeTab === 'runs' && (
          <RunsTab
            jobId={id}
            runs={recentRuns}
          />
        )}
        {activeTab === 'config' && (
          <ConfigTab
            job={job}
            dryRunResult={dryRunResult}
            dryRunMutation={dryRunMutation}
          />
        )}
        {activeTab === 'settings' && (
          <SettingsTab
            job={job}
            jobId={id}
            toggleEnabledMutation={toggleEnabledMutation}
            deleteMutation={deleteMutation}
            onNavigateEdit={() =>
              navigate({ to: '/jobs/$id/edit', params: { id } })
            }
          />
        )}
      </div>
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
      <p className="text-sm text-gray-500">
        No runs yet. Click "Run Now" to trigger a manual run.
      </p>
    )
  }

  return (
    <div className="overflow-x-auto rounded border border-gray-200">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-gray-200 bg-gray-50">
            <th className="px-3 py-2 font-medium text-gray-700">Status</th>
            <th className="px-3 py-2 font-medium text-gray-700">Trigger</th>
            <th className="px-3 py-2 font-medium text-gray-700">Sent</th>
            <th className="px-3 py-2 font-medium text-gray-700">Failed</th>
            <th className="px-3 py-2 font-medium text-gray-700">Created</th>
          </tr>
        </thead>
        <tbody>
          {runs.slice(0, 10).map((run) => (
            <tr
              key={run.id}
              className="cursor-pointer border-b border-gray-100 hover:bg-gray-50"
              onClick={() =>
                navigate({
                  to: '/jobs/$id/runs/$runId',
                  params: { id: jobId, runId: run.id },
                })
              }
            >
              <td className="px-3 py-2">
                <RunStatusBadge
                  status={run.status}
                  sendFailed={run.sendFailed}
                />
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
      </section>

      {/* SQL Query */}
      <section>
        <h3 className="text-sm font-medium text-gray-500">SQL Query</h3>
        <pre className="mt-2 overflow-x-auto rounded border border-gray-200 bg-gray-50 p-3 font-mono text-xs">
          {job.sql}
        </pre>
      </section>

      {/* Column Mapping */}
      {Object.keys(job.columnMapping).length > 0 && (
        <section>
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
                    <tr key={column} className="border-b border-gray-100">
                      <td className="px-3 py-2 font-mono text-xs">{column}</td>
                      <td className="px-3 py-2 font-mono text-xs">
                        {String(variable)}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Required Variables */}
      {job.requiredVariables.length > 0 && (
        <section>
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
        </section>
      )}

      {/* Details */}
      <section>
        <h3 className="text-sm font-medium text-gray-500">Details</h3>
        <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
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
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Settings tab
// ---------------------------------------------------------------------------

function SettingsTab({
  job,
  jobId,
  toggleEnabledMutation,
  deleteMutation,
  onNavigateEdit,
}: {
  job: {
    schedule: string | null
    enabled: boolean
  }
  jobId: string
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
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)

  return (
    <div className="space-y-8">
      {/* Schedule */}
      {job.schedule && (
        <section>
          <h3 className="text-sm font-medium text-gray-500">Schedule</h3>
          <div className="mt-2">
            <ScheduleDisplay
              expression={job.schedule}
              enabled={job.enabled}
              nextRunCount={3}
            />
          </div>
          <button
            type="button"
            onClick={() => toggleEnabledMutation.mutate(!job.enabled)}
            disabled={toggleEnabledMutation.isPending}
            className="mt-3 flex items-center gap-2 rounded border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-50 disabled:opacity-50"
          >
            {toggleEnabledMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Power className="h-4 w-4" />
            )}
            {job.enabled ? 'Disable Schedule' : 'Enable Schedule'}
          </button>
        </section>
      )}

      {/* Edit */}
      <section>
        <h3 className="text-sm font-medium text-gray-500">Edit Pipeline</h3>
        <p className="mt-1 text-sm text-gray-500">
          Change the SQL query, column mapping, template, or schedule.
        </p>
        <button
          type="button"
          onClick={onNavigateEdit}
          className="mt-3 flex items-center gap-2 rounded border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-50"
        >
          <Pencil className="h-4 w-4" />
          Edit Pipeline
        </button>
      </section>

      {/* Danger zone */}
      <section className="rounded border border-red-200 p-4">
        <h3 className="text-sm font-medium text-red-700">Danger Zone</h3>
        <p className="mt-1 text-sm text-gray-500">
          Permanently delete this pipeline and all its run history.
        </p>

        {!showDeleteConfirm ? (
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            className="mt-3 flex items-center gap-2 rounded border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
          >
            <Trash2 className="h-4 w-4" />
            Delete Pipeline
          </button>
        ) : (
          <div className="mt-3">
            <p className="text-sm font-medium text-red-700">
              Are you sure? This action cannot be undone.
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
      </section>
    </div>
  )
}
