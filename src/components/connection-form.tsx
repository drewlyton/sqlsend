import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { testConnection } from '#/functions/connections.functions'
import { Loader2 } from 'lucide-react'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Textarea } from '#/components/ui/textarea'
import { TestResult } from '#/components/test-result'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ConnectionFormValues = {
  name: string
  projectId: string
  serviceAccountKey: string
  defaultDataset: string
  location: string
}

type ConnectionFormProps = {
  initialValues: ConnectionFormValues
  devMode?: boolean
  mode: 'create' | 'edit'
  onSubmit: (values: ConnectionFormValues) => void
  isSaving?: boolean
  saveError?: string
  submitLabel?: string
  onCancel?: () => void
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ConnectionForm({
  initialValues,
  devMode = false,
  mode,
  onSubmit,
  isSaving = false,
  saveError,
  submitLabel = 'Save Data Connection',
  onCancel,
}: ConnectionFormProps) {
  const [name, setName] = useState(initialValues.name)
  const [projectId, setProjectId] = useState(initialValues.projectId)
  const [serviceAccountKey, setServiceAccountKey] = useState(
    initialValues.serviceAccountKey,
  )
  const [defaultDataset, setDefaultDataset] = useState(
    initialValues.defaultDataset,
  )
  const [location, setLocation] = useState(initialValues.location)

  const isKeyRequired = mode === 'create' && !devMode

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

  const testMutation = useMutation({
    mutationFn: () =>
      testConnection({
        data: { type: 'bigquery' as const, config: getConfig() },
      }),
  })

  function handleSubmit() {
    onSubmit({
      name: name.trim(),
      projectId: projectId.trim(),
      serviceAccountKey: serviceAccountKey.trim(),
      defaultDataset: defaultDataset.trim(),
      location: location.trim(),
    })
  }

  return (
    <div className="space-y-5">
      <div>
        <label htmlFor="name" className="mb-1.5 block text-sm font-medium text-foreground">
          Name <span className="text-destructive">*</span>
        </label>
        <Input
          id="name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="My BigQuery Data Connection"
        />
      </div>

      <div>
        <label htmlFor="type" className="mb-1.5 block text-sm font-medium text-foreground">
          Type
        </label>
        <Input id="type" type="text" value="BigQuery" disabled />
      </div>

      <div>
        <label htmlFor="projectId" className="mb-1.5 block text-sm font-medium text-foreground">
          Project ID <span className="text-destructive">*</span>
        </label>
        <Input
          id="projectId"
          type="text"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          placeholder="my-gcp-project"
        />
      </div>

      <div>
        <label htmlFor="serviceAccountKey" className="mb-1.5 block text-sm font-medium text-foreground">
          Service Account Key{' '}
          {isKeyRequired ? (
            <span className="text-destructive">*</span>
          ) : mode === 'edit' ? (
            <span className="font-normal text-muted-foreground">
              (leave blank to keep current)
            </span>
          ) : (
            <span className="font-normal text-muted-foreground">
              (optional in dev)
            </span>
          )}
        </label>
        <Textarea
          id="serviceAccountKey"
          value={serviceAccountKey}
          onChange={(e) => setServiceAccountKey(e.target.value)}
          placeholder={
            mode === 'edit'
              ? 'Paste a new key to replace, or leave blank to keep current'
              : 'Paste the contents of your service account JSON key file'
          }
          rows={6}
          className="font-mono"
        />
        {mode === 'create' && !isKeyRequired && (
          <p className="mt-1 text-xs text-muted-foreground">
            Leave blank to use local gcloud credentials (
            <code className="text-xs">
              gcloud auth application-default login
            </code>
            ).
          </p>
        )}
      </div>

      <div>
        <label htmlFor="defaultDataset" className="mb-1.5 block text-sm font-medium text-foreground">
          Default Dataset
        </label>
        <Input
          id="defaultDataset"
          type="text"
          value={defaultDataset}
          onChange={(e) => setDefaultDataset(e.target.value)}
          placeholder="my_dataset"
        />
        <p className="mt-1 text-xs text-muted-foreground">
          Optional. Used for unqualified table names.
        </p>
      </div>

      <div>
        <label htmlFor="location" className="mb-1.5 block text-sm font-medium text-foreground">
          Location
        </label>
        <Input
          id="location"
          type="text"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder="US"
        />
      </div>

      <TestResult
        result={testMutation.data ?? null}
        mutationError={testMutation.isError ? testMutation.error : null}
      />

      {saveError && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {saveError}
        </div>
      )}

      <div className="flex gap-3 pt-2">
        {mode === 'create' && (
          <Button
            variant="outline"
            onClick={() => testMutation.mutate()}
            disabled={!isFormValid || testMutation.isPending}
          >
            {testMutation.isPending && <Loader2 className="animate-spin" data-icon="inline-start" />}
            Test Connection
          </Button>
        )}

        <Button
          onClick={handleSubmit}
          disabled={!isFormValid || isSaving}
        >
          {isSaving && <Loader2 className="animate-spin" data-icon="inline-start" />}
          {submitLabel}
        </Button>

        {onCancel && (
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  )
}
