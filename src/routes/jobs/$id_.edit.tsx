import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { listConnections } from '#/functions/connections.functions'
import { listProviders } from '#/functions/providers.functions'
import { getJob, updateJobFn } from '#/functions/jobs.functions'
import type { SerializableJobWithDryRun } from '#/functions/jobs.functions'
import { PipelineForm } from '#/components/pipeline-form/pipeline-form'
import { PageHeader } from '#/components/layout/page-header'
import { BackLink } from '#/components/layout/back-link'
import { Button } from '#/components/ui/button'
import { Link } from '@tanstack/react-router'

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

function EditJob() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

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

  const updateMutation = useMutation({
    mutationFn: (values: Parameters<typeof updateJobFn>[0]['data']) =>
      updateJobFn({ data: values }),
    onSuccess: async (_result: SerializableJobWithDryRun) => {
      await queryClient.invalidateQueries({ queryKey: ['jobs'] })
      await queryClient.invalidateQueries({ queryKey: ['jobs', id] })
      navigate({ to: '/jobs/$id', params: { id } })
    },
  })

  if (!job) {
    return (
      <div className="text-center text-muted-foreground">
        <h2 className="text-2xl font-bold text-foreground">
          Pipeline not found
        </h2>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl">
      <BackLink to="/jobs/$id" params={{ id }} label="Back to pipeline" />
      <PageHeader title="Edit Pipeline" />
      <PipelineForm
        mode="edit"
        connections={connections}
        providers={providers}
        initialValues={{
          connectionId: job.connectionId,
          sql: job.sql,
          providerId: job.providerId,
          templateId: job.templateId,
          jobName: job.name,
          schedule: job.schedule ?? '',
        }}
        onSubmit={(values) =>
          updateMutation.mutate({
            id,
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
        submitLabel="Save Changes"
        isPending={updateMutation.isPending}
        submitError={updateMutation.error}
        extraActions={
          <Button
            variant="outline"
            render={<Link to="/jobs/$id" params={{ id }} />}
          >
            Cancel
          </Button>
        }
      />
    </div>
  )
}
