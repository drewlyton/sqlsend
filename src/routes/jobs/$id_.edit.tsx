import { useState, useMemo, useEffect } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { listConnections, previewQuery } from '#/functions/connections.functions'
import type { QueryPreviewResult } from '#/functions/connections.functions'
import {
  listProviders,
  getTemplateVariablesFn,
  getRecipientColumnsFn,
} from '#/functions/providers.functions'
import { getJob, updateJobFn } from '#/functions/jobs.functions'
import type { SerializableJobWithDryRun } from '#/functions/jobs.functions'
import { ResultsTable } from '#/components/results-table'
import { formatBytes } from '#/lib/format'
import { Loader2, RefreshCw, CheckCircle, XCircle } from 'lucide-react'
import type { ColumnSchema } from '#/connectors/types'

export const Route = createFileRoute('/jobs/$id_/edit')({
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
    ])
  },
  component: EditJob,
})

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

function EditJob() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // Load the existing job
  const { data: job } = useQuery({
    queryKey: ['jobs', id],
    queryFn: () => getJob({ data: { id } }),
  })

  // Fetch connections and providers for dropdowns
  const { data: connections = [] } = useQuery({
    queryKey: ['connections'],
    queryFn: () => listConnections(),
  })

  const { data: providers = [] } = useQuery({
    queryKey: ['providers'],
    queryFn: () => listProviders(),
  })

  // --- Form state, initialized from existing job ---
  const [connectionId, setConnectionId] = useState('')
  const [sql, setSql] = useState('')
  const [providerId, setProviderId] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [jobName, setJobName] = useState('')
  const [schedule, setSchedule] = useState('')

  // Initialize form state from job data (once)
  const [initialized, setInitialized] = useState(false)
  useEffect(() => {
    if (job && !initialized) {
      setConnectionId(job.connectionId)
      setSql(job.sql)
      setProviderId(job.providerId)
      setTemplateId(job.templateId)
      setJobName(job.name)
      setSchedule(job.schedule ?? '')
      setInitialized(true)
    }
  }, [job, initialized])

  // --- Section 1: Connection + SQL ---
  const preview = useMutation({
    mutationFn: (query: string) =>
      previewQuery({ data: { connectionId, sql: query } }),
  })

  // Auto-preview SQL on a 1s debounce when connection + SQL are filled
  useEffect(() => {
    if (!connectionId || !sql.trim()) {
      preview.reset()
      return
    }

    const timeout = setTimeout(() => {
      preview.mutate(sql)
    }, 1000)

    return () => clearTimeout(timeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionId, sql])

  const previewData = preview.data as QueryPreviewResult | undefined
  const previewColumns: ColumnSchema[] =
    previewData && 'columns' in previewData ? previewData.columns : []

  // --- Section 2: Provider + Template ---
  const [recipientColumns, setRecipientColumns] = useState<string[]>([])

  useEffect(() => {
    if (!providerId) {
      setRecipientColumns([])
      return
    }
    getRecipientColumnsFn({ data: { providerId } })
      .then((cols) => {
        setRecipientColumns(cols.map((c) => c.name))
      })
      .catch(() => {
        setRecipientColumns([])
      })
  }, [providerId])

  const [templateVariables, setTemplateVariables] = useState<string[]>([])

  const templateVarsMutation = useMutation({
    mutationFn: ({
      pId,
      tId,
    }: {
      pId: string
      tId: string
    }) => getTemplateVariablesFn({ data: { providerId: pId, templateId: tId } }),
    onSuccess: (vars) => {
      if (vars && vars.length > 0) {
        setTemplateVariables(vars.map((v) => v.name))
      } else {
        setTemplateVariables([])
      }
    },
  })

  // Auto-fetch template variables when provider + template are set
  useEffect(() => {
    if (!providerId || !templateId.trim()) {
      templateVarsMutation.reset()
      setTemplateVariables([])
      return
    }

    const timeout = setTimeout(() => {
      templateVarsMutation.mutate({ pId: providerId, tId: templateId })
    }, 500)

    return () => clearTimeout(timeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerId, templateId])

  // --- Required columns: recipient columns + template variables ---
  const requiredVariables = useMemo(() => {
    const seen = new Set<string>()
    const result: string[] = []
    for (const name of [...recipientColumns, ...templateVariables]) {
      if (!seen.has(name)) {
        seen.add(name)
        result.push(name)
      }
    }
    return result
  }, [recipientColumns, templateVariables])

  // Auto-mapping: match required variables to query columns by name
  const columnMapping = useMemo(() => {
    const mapping: Record<string, string> = {}
    for (const variable of requiredVariables) {
      const match = previewColumns.find(
        (col) => col.name.toLowerCase() === variable.toLowerCase(),
      )
      if (match) {
        mapping[match.name] = variable
      }
    }
    return mapping
  }, [requiredVariables, previewColumns])

  // --- Update Job ---
  const updateMutation = useMutation({
    mutationFn: () =>
      updateJobFn({
        data: {
          id,
          name: jobName.trim(),
          connectionId,
          providerId,
          sql: sql.trim(),
          templateId: templateId.trim(),
          columnMapping,
          requiredVariables,
          schedule: schedule.trim() || null,
        },
      }),
    onSuccess: async (_result: SerializableJobWithDryRun) => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      await queryClient.invalidateQueries({ queryKey: ['jobs', id] })
      navigate({ to: '/jobs/$id', params: { id } })
    },
  })

  const isFormValid =
    jobName.trim() !== '' &&
    connectionId !== '' &&
    sql.trim() !== '' &&
    providerId !== '' &&
    templateId.trim() !== ''

  if (!job) {
    return (
      <div className="text-center text-gray-500">
        <h2 className="text-2xl font-bold">Job not found</h2>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl">
      <h2 className="text-2xl font-bold">Edit Job</h2>

      <div className="mt-8 space-y-6">
        {/* Connection + SQL */}
        <div className="space-y-4">
          <div>
            <label
              htmlFor="connection"
              className="block text-sm font-medium text-gray-700"
            >
              Connection <span className="text-red-500">*</span>
            </label>
            <select
              id="connection"
              value={connectionId}
              onChange={(e) => setConnectionId(e.target.value)}
              className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
            >
              <option value="">Select a connection...</option>
              {connections.map((conn) => (
                <option key={conn.id} value={conn.id}>
                  {conn.name} ({conn.type})
                </option>
              ))}
            </select>
          </div>

          {/* SQL editor */}
          <div>
            <label
              htmlFor="sql"
              className="block text-sm font-medium text-gray-700"
            >
              SQL Query <span className="text-red-500">*</span>
            </label>
            <textarea
              id="sql"
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              placeholder="SELECT email, first_name, trial_end_date FROM users WHERE ..."
              rows={6}
              className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 font-mono text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          {/* Preview status */}
          {preview.isPending && (
            <span className="flex items-center gap-1.5 text-xs text-gray-500">
              <Loader2 className="h-3 w-3 animate-spin" />
              Running preview...
            </span>
          )}
          {preview.isError && (
            <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {preview.error instanceof Error
                ? preview.error.message
                : 'Preview failed'}
            </div>
          )}
          {previewData && 'error' in previewData && previewData.error && (
            <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {previewData.error}
            </div>
          )}

          {/* Preview results */}
          {previewData && 'columns' in previewData && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs text-gray-500">
                <span>
                  {previewData.rowCount} rows, {previewData.durationMs}ms
                  {previewData.bytesProcessed !== undefined &&
                    `, ${formatBytes(previewData.bytesProcessed)} scanned`}
                </span>
                <button
                  type="button"
                  onClick={() => preview.mutate(sql)}
                  disabled={!connectionId || !sql.trim() || preview.isPending}
                  className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 disabled:cursor-not-allowed disabled:opacity-50"
                  title="Re-run preview"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
              <ResultsTable
                columns={previewData.columns}
                rows={previewData.rows}
              />
            </div>
          )}
        </div>

        <hr className="border-gray-200" />

        {/* Provider + Template */}
        <div className="space-y-4">
          {/* Provider dropdown */}
          <div>
            <label
              htmlFor="provider"
              className="block text-sm font-medium text-gray-700"
            >
              Provider <span className="text-red-500">*</span>
            </label>
            <select
              id="provider"
              value={providerId}
              onChange={(e) => setProviderId(e.target.value)}
              className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
            >
              <option value="">Select a provider...</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.type})
                </option>
              ))}
            </select>
          </div>

          {/* Template ID */}
          <div>
            <label
              htmlFor="templateId"
              className="block text-sm font-medium text-gray-700"
            >
              Template / Workflow ID <span className="text-red-500">*</span>
            </label>
            <input
              id="templateId"
              type="text"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              placeholder="e.g. trial-expiring-reminder"
              className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
            />
            {templateVarsMutation.isPending && (
              <span className="mt-1 flex items-center gap-1.5 text-xs text-gray-500">
                <Loader2 className="h-3 w-3 animate-spin" />
                Fetching variables...
              </span>
            )}
            {templateVarsMutation.isError && (
              <p className="mt-1 text-xs text-red-600">
                Failed to fetch variables:{' '}
                {templateVarsMutation.error instanceof Error
                  ? templateVarsMutation.error.message
                  : 'Unknown error'}
              </p>
            )}
          </div>

          {/* Template variables — inline status pills */}
          {requiredVariables.length > 0 && (
            <div>
              <div className="flex items-center gap-2">
                <label className="block text-sm font-medium text-gray-700">
                  Template Variables
                </label>
                <button
                  type="button"
                  onClick={() =>
                    templateVarsMutation.mutate({
                      pId: providerId,
                      tId: templateId,
                    })
                  }
                  disabled={
                    !providerId ||
                    !templateId.trim() ||
                    templateVarsMutation.isPending
                  }
                  className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 disabled:cursor-not-allowed disabled:opacity-50"
                  title="Re-fetch variables"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {requiredVariables.map((name) => {
                  const isMapped = Object.values(columnMapping).includes(name)
                  const hasPreview = previewColumns.length > 0
                  const isSatisfied = hasPreview && isMapped

                  return (
                    <span
                      key={name}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm ${
                        isSatisfied
                          ? 'bg-green-50 text-green-700'
                          : 'bg-red-50 text-red-700'
                      }`}
                    >
                      {isSatisfied ? (
                        <CheckCircle className="h-3.5 w-3.5" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" />
                      )}
                      {name}
                    </span>
                  )
                })}
              </div>
              {(() => {
                const unmet = requiredVariables.filter((name) => {
                  const isMapped = Object.values(columnMapping).includes(name)
                  return !(previewColumns.length > 0 && isMapped)
                })
                if (unmet.length === 0) return null
                if (previewColumns.length === 0) {
                  return (
                    <p className="mt-2 text-xs text-red-600">
                      Run a query preview above to check if these variables can
                      be satisfied by your query columns.
                    </p>
                  )
                }
                return (
                  <p className="mt-2 text-xs text-red-600">
                    {unmet.length === 1
                      ? `"${unmet[0]}" doesn't match any query column. Update your SQL to return a column with this name.`
                      : `${unmet.length} variables don't match any query columns. Update your SQL to return columns matching these names.`}
                  </p>
                )
              })()}
            </div>
          )}
        </div>

        <hr className="border-gray-200" />

        {/* Name + Schedule */}
        <div className="space-y-4">
          <div>
            <label
              htmlFor="jobName"
              className="block text-sm font-medium text-gray-700"
            >
              Job Name <span className="text-red-500">*</span>
            </label>
            <input
              id="jobName"
              type="text"
              value={jobName}
              onChange={(e) => setJobName(e.target.value)}
              placeholder="Trial Expiring Reminder"
              className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="schedule"
              className="block text-sm font-medium text-gray-700"
            >
              Schedule{' '}
              <span className="font-normal text-gray-400">(optional)</span>
            </label>
            <input
              id="schedule"
              type="text"
              value={schedule}
              onChange={(e) => setSchedule(e.target.value)}
              placeholder="0 9 * * * (daily at 9am)"
              className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 font-mono text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
            />
            <p className="mt-1 text-xs text-gray-500">
              Cron expression. Leave blank for manual-only.
            </p>
          </div>
        </div>

        {updateMutation.isError && (
          <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {updateMutation.error instanceof Error
              ? updateMutation.error.message
              : 'Failed to update job'}
          </div>
        )}

        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => updateMutation.mutate()}
            disabled={!isFormValid || updateMutation.isPending}
            className="flex items-center gap-2 rounded bg-blue-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {updateMutation.isPending && (
              <Loader2 className="h-4 w-4 animate-spin" />
            )}
            Save Changes
          </button>
          <button
            type="button"
            onClick={() => navigate({ to: '/jobs/$id', params: { id } })}
            className="rounded border border-gray-300 px-6 py-2.5 text-sm font-medium hover:bg-gray-50"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
