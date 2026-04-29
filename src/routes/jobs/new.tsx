import { useState, useMemo } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { listConnections, previewQuery } from '#/functions/connections.functions'
import type { QueryPreviewResult } from '#/functions/connections.functions'
import {
  listProviders,
  getTemplateVariablesFn,
} from '#/functions/providers.functions'
import { createJobFn } from '#/functions/jobs.functions'
import type { SerializableJobWithDryRun } from '#/functions/jobs.functions'
import { ResultsTable } from '#/components/results-table'
import { formatBytes } from '#/lib/format'
import { Loader2, Plus, X } from 'lucide-react'
import type { ColumnSchema } from '#/connectors/types'

export const Route = createFileRoute('/jobs/new')({
  loader: async ({ context }) => {
    await Promise.all([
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
  component: NewJob,
})

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

function NewJob() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // Fetch connections and providers for dropdowns
  const { data: connections = [] } = useQuery({
    queryKey: ['connections'],
    queryFn: () => listConnections(),
  })

  const { data: providers = [] } = useQuery({
    queryKey: ['providers'],
    queryFn: () => listProviders(),
  })

  // --- Section 1: Connection + SQL ---
  const [connectionId, setConnectionId] = useState('')
  const [sql, setSql] = useState('')

  const preview = useMutation({
    mutationFn: (query: string) =>
      previewQuery({ data: { connectionId, sql: query } }),
  })

  const previewData = preview.data as QueryPreviewResult | undefined
  const previewColumns: ColumnSchema[] =
    previewData && 'columns' in previewData ? previewData.columns : []

  // --- Section 2: Provider + Template ---
  const [providerId, setProviderId] = useState('')
  const [templateId, setTemplateId] = useState('')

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
        // Pre-fill required variables from the provider
        setRequiredVariables(vars.map((v) => v.name))
      }
    },
  })

  function handleFetchTemplateVars() {
    if (providerId && templateId) {
      templateVarsMutation.mutate({ pId: providerId, tId: templateId })
    }
  }

  // --- Section 3: Required Variables ---
  const [requiredVariables, setRequiredVariables] = useState<string[]>([])
  const [newVarName, setNewVarName] = useState('')

  function addVariable() {
    const name = newVarName.trim()
    if (name && !requiredVariables.includes(name)) {
      setRequiredVariables((prev) => [...prev, name])
      setNewVarName('')
    }
  }

  function removeVariable(name: string) {
    setRequiredVariables((prev) => prev.filter((v) => v !== name))
    // Also remove from column mapping
    setColumnMapping((prev) => {
      const next = { ...prev }
      for (const [col, variable] of Object.entries(next)) {
        if (variable === name) delete next[col]
      }
      return next
    })
  }

  // --- Section 4: Column Mapping ---
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({})

  // Auto-suggest: when preview columns or variables change, pre-fill matches
  const autoSuggestedMapping = useMemo(() => {
    const mapping: Record<string, string> = {}
    for (const variable of requiredVariables) {
      // Find a query column that matches by name (case-insensitive)
      const match = previewColumns.find(
        (col) => col.name.toLowerCase() === variable.toLowerCase(),
      )
      if (match) {
        mapping[match.name] = variable
      }
    }
    return mapping
  }, [requiredVariables, previewColumns])

  // Merge auto-suggested with manual overrides
  const effectiveMapping = { ...autoSuggestedMapping, ...columnMapping }

  function setMappingForVariable(variable: string, columnName: string) {
    setColumnMapping((prev) => {
      const next = { ...prev }
      // Remove any existing mapping to this variable
      for (const [col, v] of Object.entries(next)) {
        if (v === variable) delete next[col]
      }
      // Set the new mapping
      if (columnName) {
        next[columnName] = variable
      }
      return next
    })
  }

  // --- Section 5: Name + Schedule ---
  const [jobName, setJobName] = useState('')
  const [schedule, setSchedule] = useState('')

  // --- Create Job ---
  const createMutation = useMutation({
    mutationFn: () =>
      createJobFn({
        data: {
          name: jobName.trim(),
          connectionId,
          providerId,
          sql: sql.trim(),
          templateId: templateId.trim(),
          columnMapping: effectiveMapping,
          requiredVariables,
          schedule: schedule.trim() || null,
        },
      }),
    onSuccess: async (result: SerializableJobWithDryRun) => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      navigate({ to: '/jobs/$id', params: { id: result.id } })
    },
  })

  const isFormValid =
    jobName.trim() !== '' &&
    connectionId !== '' &&
    sql.trim() !== '' &&
    providerId !== '' &&
    templateId.trim() !== ''

  return (
    <div className="mx-auto max-w-3xl">
      <h2 className="text-2xl font-bold">New Job</h2>

      <div className="mt-8 space-y-10">
        {/* =============================================================== */}
        {/* Section 1: Connection + SQL */}
        {/* =============================================================== */}
        <section>
          <h3 className="text-lg font-semibold">1. Connection & SQL</h3>

          <div className="mt-4 space-y-4">
            {/* Connection dropdown */}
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

            {/* Preview button */}
            <button
              type="button"
              onClick={() => preview.mutate(sql)}
              disabled={
                !connectionId || sql.trim() === '' || preview.isPending
              }
              className="flex items-center gap-2 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {preview.isPending && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              Preview
            </button>

            {/* Preview error */}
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
                <div className="text-xs text-gray-500">
                  {previewData.rowCount} rows, {previewData.durationMs}ms
                  {previewData.bytesProcessed !== undefined &&
                    `, ${formatBytes(previewData.bytesProcessed)} scanned`}
                </div>
                <ResultsTable
                  columns={previewData.columns}
                  rows={previewData.rows}
                />
              </div>
            )}
          </div>
        </section>

        {/* =============================================================== */}
        {/* Section 2: Provider + Template */}
        {/* =============================================================== */}
        <section>
          <h3 className="text-lg font-semibold">2. Provider & Template</h3>

          <div className="mt-4 space-y-4">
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
              <div className="mt-1 flex gap-2">
                <input
                  id="templateId"
                  type="text"
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value)}
                  placeholder="e.g. trial-expiring-reminder"
                  className="block flex-1 rounded border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleFetchTemplateVars}
                  disabled={
                    !providerId ||
                    !templateId.trim() ||
                    templateVarsMutation.isPending
                  }
                  className="flex items-center gap-2 rounded border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {templateVarsMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Fetch Variables
                </button>
              </div>
              {templateVarsMutation.isSuccess && (
                <p className="mt-1 text-xs text-gray-500">
                  {templateVarsMutation.data === null
                    ? 'No trigger data schema configured on this workflow. Add variables manually below.'
                    : `Found ${templateVarsMutation.data.length} variable(s).`}
                </p>
              )}
              {templateVarsMutation.isError && (
                <p className="mt-1 text-xs text-red-600">
                  Failed to fetch variables:{' '}
                  {templateVarsMutation.error instanceof Error
                    ? templateVarsMutation.error.message
                    : 'Unknown error'}
                  . Add variables manually below.
                </p>
              )}
            </div>
          </div>
        </section>

        {/* =============================================================== */}
        {/* Section 3: Required Variables */}
        {/* =============================================================== */}
        <section>
          <h3 className="text-lg font-semibold">3. Required Variables</h3>
          <p className="mt-1 text-sm text-gray-500">
            Template variables that must be present in the query results.
          </p>

          <div className="mt-4 space-y-3">
            {requiredVariables.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {requiredVariables.map((name) => (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 text-sm text-blue-700"
                  >
                    {name}
                    <button
                      type="button"
                      onClick={() => removeVariable(name)}
                      className="ml-1 rounded-full p-0.5 hover:bg-blue-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={newVarName}
                onChange={(e) => setNewVarName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addVariable()
                  }
                }}
                placeholder="Variable name (e.g. first_name)"
                className="block flex-1 rounded border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={addVariable}
                disabled={!newVarName.trim()}
                className="flex items-center gap-1 rounded border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                Add
              </button>
            </div>
          </div>
        </section>

        {/* =============================================================== */}
        {/* Section 4: Column Mapping */}
        {/* =============================================================== */}
        {requiredVariables.length > 0 && previewColumns.length > 0 && (
          <section>
            <h3 className="text-lg font-semibold">4. Column Mapping</h3>
            <p className="mt-1 text-sm text-gray-500">
              Map each required template variable to a query column.
              Auto-suggested matches are pre-selected.
            </p>

            <div className="mt-4 overflow-x-auto rounded border border-gray-200">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50">
                    <th className="px-3 py-2 font-medium text-gray-700">
                      Template Variable
                    </th>
                    <th className="px-3 py-2 font-medium text-gray-700">
                      Query Column
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {requiredVariables.map((variable) => {
                    // Find which column is currently mapped to this variable
                    const mappedColumn = Object.entries(
                      effectiveMapping,
                    ).find(([, v]) => v === variable)?.[0]

                    return (
                      <tr
                        key={variable}
                        className="border-b border-gray-100"
                      >
                        <td className="px-3 py-2 font-mono text-xs">
                          {variable}
                        </td>
                        <td className="px-3 py-2">
                          <select
                            value={mappedColumn ?? ''}
                            onChange={(e) =>
                              setMappingForVariable(variable, e.target.value)
                            }
                            className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                          >
                            <option value="">-- Not mapped --</option>
                            {previewColumns.map((col) => (
                              <option key={col.name} value={col.name}>
                                {col.name} ({col.type})
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* =============================================================== */}
        {/* Section 5: Name + Schedule */}
        {/* =============================================================== */}
        <section>
          <h3 className="text-lg font-semibold">5. Job Name & Schedule</h3>

          <div className="mt-4 space-y-4">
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
                <span className="text-gray-400 font-normal">(optional)</span>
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
        </section>

        {/* =============================================================== */}
        {/* Create button */}
        {/* =============================================================== */}
        {createMutation.isError && (
          <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {createMutation.error instanceof Error
              ? createMutation.error.message
              : 'Failed to create job'}
          </div>
        )}

        <div className="border-t border-gray-200 pt-6">
          <button
            type="button"
            onClick={() => createMutation.mutate()}
            disabled={!isFormValid || createMutation.isPending}
            className="flex items-center gap-2 rounded bg-blue-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {createMutation.isPending && (
              <Loader2 className="h-4 w-4 animate-spin" />
            )}
            Create Job
          </button>
        </div>
      </div>
    </div>
  )
}
