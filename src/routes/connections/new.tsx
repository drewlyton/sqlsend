import {
  createFileRoute,
  useNavigate,
  useRouteContext,
} from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createConnection } from '#/functions/connections.functions'
import {
  ConnectionForm,
  type ConnectionFormValues,
} from '#/components/connection-form'

export const Route = createFileRoute('/connections/new')({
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
      navigate({ to: '/connections/$id', params: { id: created.id } })
    },
  })

  return (
    <div className="mx-auto max-w-xl">
      <h2 className="text-2xl font-bold">New Connection</h2>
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
                : 'Failed to save connection'
              : undefined
          }
          submitLabel="Save Connection"
        />
      </div>
    </div>
  )
}
