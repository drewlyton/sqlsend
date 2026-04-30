import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { listConnections } from '#/functions/connections.functions'
import { listProviders } from '#/functions/providers.functions'
import { createJobFn } from '#/functions/jobs.functions'
import type { SerializableJobWithDryRun } from '#/functions/jobs.functions'
import { PipelineForm } from '#/components/pipeline-form/pipeline-form'
import { PageHeader } from '#/components/layout/page-header'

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

function NewJob() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { data: connections = [] } = useQuery({
    queryKey: ['connections'],
    queryFn: () => listConnections(),
  })

  const { data: providers = [] } = useQuery({
    queryKey: ['providers'],
    queryFn: () => listProviders(),
  })

  const createMutation = useMutation({
    mutationFn: (values: Parameters<typeof createJobFn>[0]['data']) =>
      createJobFn({ data: values }),
    onSuccess: async (result: SerializableJobWithDryRun) => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      navigate({ to: '/jobs/$id', params: { id: result.id } })
    },
  })

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="New Pipeline" />
      <PipelineForm
        mode="create"
        connections={connections}
        providers={providers}
        onSubmit={(values) =>
          createMutation.mutate({
            name: values.name,
            connectionId: values.connectionId,
            providerId: values.providerId,
            sql: values.sql,
            templateId: values.templateId,
            columnMapping: values.columnMapping,
            requiredVariables: values.requiredVariables,
            schedule: values.schedule,
          })
        }
        submitLabel="Create Pipeline"
        isPending={createMutation.isPending}
        submitError={createMutation.error}
      />
    </div>
  )
}
