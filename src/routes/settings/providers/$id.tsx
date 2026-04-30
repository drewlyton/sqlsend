import { useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  getProvider,
  updateProviderFn,
  deleteProviderFn,
  testSavedProviderFn,
} from '#/functions/providers.functions'
import {
  ProviderForm,
  type ProviderFormValues,
} from '#/components/provider-form'
import type { ProviderType } from '#/providers/types'
import { ServiceBadge } from '#/components/service-icon'
import { BackLink } from '#/components/layout/back-link'
import { PageHeader } from '#/components/layout/page-header'
import { DetailGrid } from '#/components/layout/detail-grid'
import { DeleteConfirmation } from '#/components/delete-confirmation'
import { TestResult } from '#/components/test-result'
import { Button } from '#/components/ui/button'
import { Loader2, Pencil } from 'lucide-react'

export const Route = createFileRoute('/settings/providers/$id')({
  loader: async ({ context, params }) => {
    await context.queryClient.ensureQueryData({
      queryKey: ['providers', params.id],
      queryFn: () => getProvider({ data: { id: params.id } }),
    })
  },
  component: ProviderDetail,
})

function ProviderDetail() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { data: provider } = useQuery({
    queryKey: ['providers', id],
    queryFn: () => getProvider({ data: { id } }),
  })

  const [isEditing, setIsEditing] = useState(false)

  const updateMutation = useMutation({
    mutationFn: (values: ProviderFormValues) => {
      const config: Record<string, unknown> = {}
      for (const [key, value] of Object.entries(values.config)) {
        const trimmed = value.trim()
        if (trimmed) config[key] = trimmed
      }

      return updateProviderFn({
        data: {
          id,
          name: values.name,
          config,
        },
      })
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['providers', id] })
      await queryClient.invalidateQueries({ queryKey: ['providers'] })
      setIsEditing(false)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => deleteProviderFn({ data: { id } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['providers'] })
      navigate({ to: '/settings' })
    },
  })

  const testMutation = useMutation({
    mutationFn: () => testSavedProviderFn({ data: { id } }),
  })

  if (!provider) {
    return (
      <div className="text-center text-muted-foreground">
        <h2 className="text-2xl font-bold text-foreground">Email Sender not found</h2>
        <p className="mt-2 text-sm">
          The email sender you're looking for doesn't exist.
        </p>
      </div>
    )
  }

  const editInitialValues: ProviderFormValues = {
    name: provider.name,
    type: provider.type as ProviderType,
    config: {},
  }

  if (isEditing) {
    return (
      <div className="mx-auto max-w-xl">
        <h2 className="text-2xl font-bold text-foreground">Edit Email Sender</h2>
        <div className="mt-6">
          <ProviderForm
            initialValues={editInitialValues}
            mode="edit"
            onSubmit={(values) => updateMutation.mutate(values)}
            isSaving={updateMutation.isPending}
            saveError={
              updateMutation.isError
                ? updateMutation.error instanceof Error
                  ? updateMutation.error.message
                  : 'Failed to update email sender'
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

  const detailItems = [
    { label: 'Type', value: <ServiceBadge type={provider.type} size={14} /> },
    ...Object.entries(provider.config).map(([key, value]) => ({
      label: key,
      value: <span className="font-mono text-xs">{String(value)}</span>,
    })),
    { label: 'Created', value: new Date(provider.createdAt).toLocaleDateString() },
    { label: 'Updated', value: new Date(provider.updatedAt).toLocaleDateString() },
  ]

  return (
    <div>
      <BackLink to="/settings" label="Back to Settings" />

      {/* Provider info */}
      <PageHeader title={provider.name}>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setIsEditing(true)}
          title="Edit email sender"
        >
          <Pencil className="h-4 w-4" />
        </Button>
        <DeleteConfirmation
          onConfirm={() => deleteMutation.mutate()}
          isPending={deleteMutation.isPending}
          title="Delete Email Sender"
          description="Are you sure you want to delete this email sender? This action cannot be undone."
        />
      </PageHeader>

      <DetailGrid items={detailItems} />

      {/* Test connection */}
      <div className="mt-6">
        <Button
          variant="outline"
          onClick={() => testMutation.mutate()}
          disabled={testMutation.isPending}
        >
          {testMutation.isPending && (
            <Loader2 className="animate-spin" data-icon="inline-start" />
          )}
          Test Connection
        </Button>

        <div className="mt-3">
          <TestResult
            result={testMutation.isSuccess ? testMutation.data : null}
            mutationError={testMutation.isError ? testMutation.error : null}
          />
        </div>
      </div>
    </div>
  )
}
