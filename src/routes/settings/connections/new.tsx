import {
  createFileRoute,
  useNavigate,
  useRouteContext,
  Link,
} from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createConnection } from '#/functions/connections.functions'
import {
  ConnectionForm,
  type ConnectionFormValues,
} from '#/components/connection-form'
import { ChevronLeft } from 'lucide-react'

export const Route = createFileRoute('/settings/connections/new')({
  component: NewConnection,
})

const emptyValues: ConnectionFormValues = {
  name: '',
  projectId: '',
  serviceAccountKey: '',
  defaultDataset: '',
  location: '',
}

function NewConnection() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const routeContext = useRouteContext({ from: '__root__' })
  const devMode = (routeContext as Record<string, unknown>).devMode as
    | boolean
    | undefined

  const saveMutation = useMutation({
    mutationFn: (values: ConnectionFormValues) =>
      createConnection({
        data: {
          name: values.name,
          type: 'bigquery' as const,
          config: {
            projectId: values.projectId,
            ...(values.serviceAccountKey
              ? { serviceAccountKey: values.serviceAccountKey }
              : {}),
            ...(values.defaultDataset
              ? { defaultDataset: values.defaultDataset }
              : {}),
            ...(values.location ? { location: values.location } : {}),
          },
        },
      }),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['connections'] })
      navigate({
        to: '/settings/connections/$id',
        params: { id: created.id },
      })
    },
  })

  return (
    <div className="mx-auto max-w-xl">
      <Link
        to="/settings"
        className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        <ChevronLeft className="h-4 w-4" />
        Back to Settings
      </Link>

      <h2 className="text-2xl font-bold">New Data Connection</h2>
      <div className="mt-6">
        <ConnectionForm
          initialValues={emptyValues}
          devMode={devMode ?? false}
          mode="create"
          onSubmit={(values) => saveMutation.mutate(values)}
          isSaving={saveMutation.isPending}
          saveError={
            saveMutation.isError
              ? saveMutation.error instanceof Error
                ? saveMutation.error.message
                : 'Failed to save data connection'
              : undefined
          }
          submitLabel="Save Data Connection"
        />
      </div>
    </div>
  )
}
