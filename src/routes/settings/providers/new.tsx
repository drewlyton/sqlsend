import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createProviderFn } from '#/functions/providers.functions'
import {
  ProviderForm,
  type ProviderFormValues,
} from '#/components/provider-form'
import { BackLink } from '#/components/layout/back-link'
import { PageHeader } from '#/components/layout/page-header'

export const Route = createFileRoute('/settings/providers/new')({
  component: NewProvider,
})

const emptyValues: ProviderFormValues = {
  name: '',
  type: 'knock',
  config: {},
}

function NewProvider() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const saveMutation = useMutation({
    mutationFn: (values: ProviderFormValues) => {
      const config: Record<string, unknown> = {}
      for (const [key, value] of Object.entries(values.config)) {
        const trimmed = value.trim()
        if (trimmed) config[key] = trimmed
      }

      return createProviderFn({
        data: {
          name: values.name,
          type: values.type,
          config,
        },
      })
    },
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['providers'] })
      navigate({
        to: '/settings/providers/$id',
        params: { id: created.id },
      })
    },
  })

  return (
    <div className="mx-auto max-w-xl">
      <BackLink to="/settings" label="Back to Settings" />
      <PageHeader title="New Email Provider" />
      <ProviderForm
        initialValues={emptyValues}
        mode="create"
        onSubmit={(values) => saveMutation.mutate(values)}
        isSaving={saveMutation.isPending}
        saveError={
          saveMutation.isError
            ? saveMutation.error instanceof Error
              ? saveMutation.error.message
              : 'Failed to save email provider'
            : undefined
        }
        submitLabel="Save Email Provider"
      />
    </div>
  )
}
