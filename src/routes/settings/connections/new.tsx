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
import { BackLink } from '#/components/layout/back-link'
import { PageHeader } from '#/components/layout/page-header'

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
      <BackLink to="/settings" label="Back to Settings" />
      <PageHeader title="New Data Connection" />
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
  )
}
