import { useState } from 'react'
import {
  createFileRoute,
  useRouteContext,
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
import { ServiceBadge } from '#/components/service-icon'
import { BackLink } from '#/components/layout/back-link'
import { PageHeader } from '#/components/layout/page-header'
import { DetailGrid } from '#/components/layout/detail-grid'
import { Button } from '#/components/ui/button'
import { Textarea } from '#/components/ui/textarea'
import { Loader2, Pencil } from 'lucide-react'
import type { ConnectionType } from '#/connectors/types'

export const Route = createFileRoute('/settings/connections/$id')({
  loader: async ({ context, params }) => {
    await context.queryClient.ensureQueryData({
      queryKey: ['connections', params.id],
      queryFn: () => getConnection({ data: { id: params.id } }),
    })
  },
  component: ConnectionDetail,
})

// ---------------------------------------------------------------------------
// Build detail items based on connection type
// ---------------------------------------------------------------------------

function getDetailItems(
  connection: { type: string; config: Record<string, string>; createdAt: Date | string },
) {
  const config = connection.config
  const items: Array<{ label: string; value: React.ReactNode }> = [
    { label: 'Type', value: <ServiceBadge type={connection.type} size={14} /> },
  ]

  if (connection.type === 'bigquery') {
    items.push({ label: 'Project ID', value: <span className="font-mono text-xs">{config.projectId}</span> })
    if (config.defaultDataset) {
      items.push({ label: 'Default Dataset', value: <span className="font-mono text-xs">{config.defaultDataset}</span> })
    }
    if (config.location) {
      items.push({ label: 'Location', value: <span className="font-mono text-xs">{config.location}</span> })
    }
  } else if (connection.type === 'postgres') {
    items.push({ label: 'Host', value: <span className="font-mono text-xs">{config.host}{config.port ? `:${config.port}` : ':5432'}</span> })
    items.push({ label: 'Database', value: <span className="font-mono text-xs">{config.database}</span> })
    items.push({ label: 'User', value: <span className="font-mono text-xs">{config.user}</span> })
    items.push({ label: 'SSL', value: config.ssl === 'false' ? 'Disabled' : 'Enabled' })
  }

  items.push({ label: 'Created', value: new Date(connection.createdAt).toLocaleDateString() })
  return items
}

// ---------------------------------------------------------------------------
// Build initial form values from a connection for edit mode
// ---------------------------------------------------------------------------

function buildEditInitialValues(
  connection: { name: string; type: string; config: Record<string, string> },
): ConnectionFormValues {
  const config = { ...connection.config }

  // Sensitive fields are redacted on the client — clear them so the form
  // shows empty (user can paste a new value or leave blank to keep current).
  if ('serviceAccountKey' in config) config.serviceAccountKey = ''
  if ('password' in config) config.password = ''

  return {
    name: connection.name,
    type: connection.type as ConnectionType,
    config,
  }
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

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
          config: values.config,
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
      <div className="text-center text-muted-foreground">
        <h2 className="text-2xl font-bold text-foreground">Data Source not found</h2>
        <p className="mt-2 text-sm">
          The data source you're looking for doesn't exist.
        </p>
      </div>
    )
  }

  const config = connection.config as Record<string, string>
  const previewData = preview.data as QueryPreviewResult | undefined

  if (isEditing) {
    return (
      <div className="mx-auto max-w-xl">
        <h2 className="text-2xl font-bold text-foreground">Edit Data Source</h2>
        <div className="mt-6">
          <ConnectionForm
            initialValues={buildEditInitialValues({ ...connection, config })}
            devMode={devMode ?? false}
            mode="edit"
            onSubmit={(values) => updateMutation.mutate(values)}
            isSaving={updateMutation.isPending}
            saveError={
              updateMutation.isError
                ? updateMutation.error instanceof Error
                  ? updateMutation.error.message
                  : 'Failed to update data source'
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
      <BackLink to="/settings" label="Back to Settings" />

      {/* Connection info */}
      <PageHeader title={connection.name}>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setIsEditing(true)}
          title="Edit data source"
        >
          <Pencil className="h-4 w-4" />
        </Button>
      </PageHeader>

      <DetailGrid items={getDetailItems({ ...connection, config })} />

      {/* Query Preview */}
      <div className="mt-8">
        <h3 className="text-lg font-semibold text-foreground">Query Preview</h3>

        <Textarea
          value={sql}
          onChange={(e) => setSql(e.target.value)}
          placeholder={
            connection.type === 'postgres'
              ? 'SELECT * FROM your_table LIMIT 10'
              : 'SELECT * FROM your_dataset.your_table LIMIT 10'
          }
          rows={5}
          className="mt-3 font-mono"
        />

        <Button
          onClick={() => preview.mutate(sql)}
          disabled={sql.trim() === '' || preview.isPending}
          className="mt-3"
        >
          {preview.isPending && (
            <Loader2 className="animate-spin" data-icon="inline-start" />
          )}
          Run Preview
        </Button>

        {/* Error from mutation itself (network error, etc.) */}
        {preview.isError && (
          <div className="mt-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {preview.error instanceof Error
              ? preview.error.message
              : 'Preview failed'}
          </div>
        )}

        {/* Query error (returned in response body, not thrown) */}
        {previewData && 'error' in previewData && previewData.error && (
          <div className="mt-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {previewData.error}
          </div>
        )}

        {/* Success: results table + metadata */}
        {previewData && 'columns' in previewData && (
          <div className="mt-4 space-y-3">
            <div className="text-xs text-muted-foreground">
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
