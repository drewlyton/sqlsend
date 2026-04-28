import { useState } from 'react'
import {
  createFileRoute,
  useNavigate,
  useRouteContext,
} from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  createConnection,
  testConnection,
} from '#/functions/connections.functions'
import { CheckCircle, XCircle, Loader2 } from 'lucide-react'

export const Route = createFileRoute('/connections/new')({
  component: NewConnection,
})

function NewConnection() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const routeContext = useRouteContext({ from: '__root__' })
  const devMode = (routeContext as Record<string, unknown>).devMode as
    | boolean
    | undefined

  // Form state
  const [name, setName] = useState('')
  const [projectId, setProjectId] = useState('')
  const [serviceAccountKey, setServiceAccountKey] = useState('')
  const [defaultDataset, setDefaultDataset] = useState('')
  const [location, setLocation] = useState('')

  const isKeyRequired = !devMode
  const isFormValid =
    name.trim() !== '' &&
    projectId.trim() !== '' &&
    (!isKeyRequired || serviceAccountKey.trim() !== '')

  function getConfig() {
    return {
      projectId: projectId.trim(),
      ...(serviceAccountKey.trim()
        ? { serviceAccountKey: serviceAccountKey.trim() }
        : {}),
      ...(defaultDataset.trim()
        ? { defaultDataset: defaultDataset.trim() }
        : {}),
      ...(location.trim() ? { location: location.trim() } : {}),
    }
  }

  // Test mutation
  const testMutation = useMutation({
    mutationFn: () =>
      testConnection({
        data: { type: 'bigquery' as const, config: getConfig() },
      }),
  })

  // Save mutation
  const saveMutation = useMutation({
    mutationFn: () =>
      createConnection({
        data: {
          name: name.trim(),
          type: 'bigquery' as const,
          config: getConfig(),
        },
      }),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['connections'] })
      navigate({ to: '/connections/$id', params: { id: created.id } })
    },
  })

  return (
    <div className="mx-auto max-w-xl">
      <h2 className="text-2xl font-bold">New Connection</h2>

      <div className="mt-6 space-y-5">
        {/* Name */}
        <div>
          <label
            htmlFor="name"
            className="block text-sm font-medium text-gray-700"
          >
            Name <span className="text-red-500">*</span>
          </label>
          <input
            id="name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="My BigQuery Connection"
            className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
          />
        </div>

        {/* Type */}
        <div>
          <label
            htmlFor="type"
            className="block text-sm font-medium text-gray-700"
          >
            Type
          </label>
          <select
            id="type"
            disabled
            className="mt-1 block w-full rounded border border-gray-300 bg-gray-50 px-3 py-2 text-sm shadow-sm"
          >
            <option value="bigquery">BigQuery</option>
          </select>
        </div>

        {/* Project ID */}
        <div>
          <label
            htmlFor="projectId"
            className="block text-sm font-medium text-gray-700"
          >
            Project ID <span className="text-red-500">*</span>
          </label>
          <input
            id="projectId"
            type="text"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            placeholder="my-gcp-project"
            className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
          />
        </div>

        {/* Service Account Key */}
        <div>
          <label
            htmlFor="serviceAccountKey"
            className="block text-sm font-medium text-gray-700"
          >
            Service Account Key{' '}
            {isKeyRequired ? (
              <span className="text-red-500">*</span>
            ) : (
              <span className="text-gray-400 font-normal">
                (optional in dev)
              </span>
            )}
          </label>
          <textarea
            id="serviceAccountKey"
            value={serviceAccountKey}
            onChange={(e) => setServiceAccountKey(e.target.value)}
            placeholder="Paste the contents of your service account JSON key file"
            rows={6}
            className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 font-mono text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
          />
          {!isKeyRequired && (
            <p className="mt-1 text-xs text-gray-500">
              Leave blank to use local gcloud credentials (
              <code className="text-xs">
                gcloud auth application-default login
              </code>
              ).
            </p>
          )}
        </div>

        {/* Default Dataset */}
        <div>
          <label
            htmlFor="defaultDataset"
            className="block text-sm font-medium text-gray-700"
          >
            Default Dataset
          </label>
          <input
            id="defaultDataset"
            type="text"
            value={defaultDataset}
            onChange={(e) => setDefaultDataset(e.target.value)}
            placeholder="my_dataset"
            className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
          />
          <p className="mt-1 text-xs text-gray-500">
            Optional. Used for unqualified table names.
          </p>
        </div>

        {/* Location */}
        <div>
          <label
            htmlFor="location"
            className="block text-sm font-medium text-gray-700"
          >
            Location
          </label>
          <input
            id="location"
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="US"
            className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
          />
        </div>

        {/* Test result feedback */}
        {testMutation.isSuccess && (
          <div className="flex items-center gap-2 text-sm">
            {testMutation.data.success ? (
              <>
                <CheckCircle className="h-4 w-4 text-green-600" />
                <span className="text-green-700">
                  Connected ({testMutation.data.latencyMs}ms)
                </span>
              </>
            ) : (
              <>
                <XCircle className="h-4 w-4 text-red-600" />
                <span className="text-red-700">{testMutation.data.error}</span>
              </>
            )}
          </div>
        )}
        {testMutation.isError && (
          <div className="flex items-center gap-2 text-sm">
            <XCircle className="h-4 w-4 text-red-600" />
            <span className="text-red-700">
              {testMutation.error instanceof Error
                ? testMutation.error.message
                : 'Test failed'}
            </span>
          </div>
        )}

        {/* Save error feedback */}
        {saveMutation.isError && (
          <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {saveMutation.error instanceof Error
              ? saveMutation.error.message
              : 'Failed to save connection'}
          </div>
        )}

        {/* Actions */}
        <div className="flex gap-3 pt-2">
          <button
            type="button"
            onClick={() => testMutation.mutate()}
            disabled={!isFormValid || testMutation.isPending}
            className="flex items-center gap-2 rounded border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {testMutation.isPending && (
              <Loader2 className="h-4 w-4 animate-spin" />
            )}
            Test Connection
          </button>

          <button
            type="button"
            onClick={() => saveMutation.mutate()}
            disabled={!isFormValid || saveMutation.isPending}
            className="flex items-center gap-2 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saveMutation.isPending && (
              <Loader2 className="h-4 w-4 animate-spin" />
            )}
            Save Connection
          </button>
        </div>
      </div>
    </div>
  )
}
