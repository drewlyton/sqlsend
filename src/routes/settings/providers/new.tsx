import { createFileRoute, useNavigate, Link } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createProviderFn } from '#/functions/providers.functions'
import {
  ProviderForm,
  type ProviderFormValues,
} from '#/components/provider-form'
import { ChevronLeft } from 'lucide-react'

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
      // Build config object from the form values, trimming empty strings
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
      <Link
        to="/settings"
        className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        <ChevronLeft className="h-4 w-4" />
        Back to Settings
      </Link>

      <h2 className="text-2xl font-bold">New Email Provider</h2>
      <div className="mt-6">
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
    </div>
  )
}
