import { useState } from 'react'
import {
  createFileRoute,
  useRouteContext,
  Link,
} from '@tanstack/react-router'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  getConnection,
  previewQuery,
  updateConnectionFn,
} from '#/functions/connections.functions'
import type { QueryPreviewResult } from '#/functions/connections.functions'
import { ResultsTable } from '#/components/results-table'
import {
  ConnectionForm,
  type ConnectionFormValues,
} from '#/components/connection-form'
import { formatBytes } from '#/lib/format'
import { Loader2, Pencil, ChevronLeft } from 'lucide-react'

export const Route = createFileRoute('/settings/connections/$id')({
  loader: async ({ context, params }) => {
    await context.queryClient.ensureQueryData({
      queryKey: ['connections', params.id],
      queryFn: () => getConnection({ data: { id: params.id } }),
    })
  },
  component: ConnectionDetail,
})

function ConnectionDetail() {
  const { id } = Route.useParams()
  const queryClient = useQueryClient()
  const routeContext = useRouteContext({ from: '__root__' })
  const devMode = (routeContext as Record<string, unknown>).devMode as
    | boolean
    | undefined

  const { data: connection } = useQuery({
    queryKey: ['connections', id],
    queryFn: () => getConnection({ data: { id } }),
  })

  const [isEditing, setIsEditing] = useState(false)
  const [sql, setSql] = useState('')

  const preview = useMutation({
    mutationFn: (query: string) =>
      previewQuery({ data: { connectionId: id, sql: query } }),
  })

  const updateMutation = useMutation({
    mutationFn: (values: ConnectionFormValues) =>
      updateConnectionFn({
        data: {
          id,
          name: values.name,
          config: {
            ...(values.projectId ? { projectId: values.projectId } : {}),
            ...(values.serviceAccountKey
              ? { serviceAccountKey: values.serviceAccountKey }
              : {}),
            ...(values.defaultDataset !== undefined
              ? { defaultDataset: values.defaultDataset }
              : {}),
            ...(values.location !== undefined
              ? { location: values.location }
              : {}),
          },
        },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['connections', id] })
      await queryClient.invalidateQueries({ queryKey: ['connections'] })
      setIsEditing(false)
    },
  })

  if (!connection) {
    return (
      <div className="text-center text-gray-500">
        <h2 className="text-2xl font-bold">Data Connection not found</h2>
        <p className="mt-2 text-sm">
          The data connection you're looking for doesn't exist.
        </p>
      </div>
    )
  }

  const config = connection.config as Record<string, string>
  const previewData = preview.data as QueryPreviewResult | undefined

  // Build initial values for the edit form from the current connection.
  // serviceAccountKey is always empty — it's redacted, so the user
  // must paste a new one or leave blank to keep the current value.
  const editInitialValues: ConnectionFormValues = {
    name: connection.name,
    projectId: config.projectId ?? '',
    serviceAccountKey: '',
    defaultDataset: config.defaultDataset ?? '',
    location: config.location ?? '',
  }

  if (isEditing) {
    return (
      <div className="mx-auto max-w-xl">
        <h2 className="text-2xl font-bold">Edit Data Connection</h2>
        <div className="mt-6">
          <ConnectionForm
            initialValues={editInitialValues}
            devMode={devMode ?? false}
            mode="edit"
            onSubmit={(values) => updateMutation.mutate(values)}
            isSaving={updateMutation.isPending}
            saveError={
              updateMutation.isError
                ? updateMutation.error instanceof Error
                  ? updateMutation.error.message
                  : 'Failed to update data connection'
                : undefined
            }
            submitLabel="Save Changes"
            onCancel={() => {
              updateMutation.reset()
              setIsEditing(false)
            }}
          />
        </div>
      </div>
    )
  }

  return (
    <div>
      {/* Back link */}
      <Link
        to="/settings"
        className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        <ChevronLeft className="h-4 w-4" />
        Back to Settings
      </Link>

      {/* Connection info */}
      <div className="flex items-center gap-3">
        <h2 className="text-2xl font-bold">{connection.name}</h2>
        <button
          type="button"
          onClick={() => setIsEditing(true)}
          className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          title="Edit data connection"
        >
          <Pencil className="h-4 w-4" />
        </button>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="font-medium text-gray-500">Type</dt>
          <dd className="mt-0.5 capitalize">{connection.type}</dd>
        </div>
        <div>
          <dt className="font-medium text-gray-500">Project ID</dt>
          <dd className="mt-0.5 font-mono text-xs">{config.projectId}</dd>
        </div>
        {config.defaultDataset && (
          <div>
            <dt className="font-medium text-gray-500">Default Dataset</dt>
            <dd className="mt-0.5 font-mono text-xs">
              {config.defaultDataset}
            </dd>
          </div>
        )}
        {config.location && (
          <div>
            <dt className="font-medium text-gray-500">Location</dt>
            <dd className="mt-0.5 font-mono text-xs">{config.location}</dd>
          </div>
        )}
        <div>
          <dt className="font-medium text-gray-500">Created</dt>
          <dd className="mt-0.5">
            {new Date(connection.createdAt).toLocaleDateString()}
          </dd>
        </div>
      </dl>

      {/* Query Preview */}
      <div className="mt-8">
        <h3 className="text-lg font-semibold">Query Preview</h3>

        <textarea
          value={sql}
          onChange={(e) => setSql(e.target.value)}
          placeholder="SELECT * FROM your_dataset.your_table LIMIT 10"
          rows={5}
          className="mt-3 block w-full rounded border border-gray-300 px-3 py-2 font-mono text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
        />

        <button
          type="button"
          onClick={() => preview.mutate(sql)}
          disabled={sql.trim() === '' || preview.isPending}
          className="mt-3 flex items-center gap-2 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {preview.isPending && (
            <Loader2 className="h-4 w-4 animate-spin" />
          )}
          Run Preview
        </button>

        {/* Error from mutation itself (network error, etc.) */}
        {preview.isError && (
          <div className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {preview.error instanceof Error
              ? preview.error.message
              : 'Preview failed'}
          </div>
        )}

        {/* Query error (returned in response body, not thrown) */}
        {previewData && 'error' in previewData && previewData.error && (
          <div className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {previewData.error}
          </div>
        )}

        {/* Success: results table + metadata */}
        {previewData && 'columns' in previewData && (
          <div className="mt-4 space-y-3">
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
    </div>
  )
}
