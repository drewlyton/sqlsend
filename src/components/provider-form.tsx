import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { testProviderFn } from '#/functions/providers.functions'
import { Loader2 } from 'lucide-react'
import { ServiceIcon, serviceLabel } from '#/components/service-icon'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { TestResult } from '#/components/test-result'
import type { ProviderType } from '#/providers/types'

// ---------------------------------------------------------------------------
// Provider type options for the card selector
// ---------------------------------------------------------------------------

const PROVIDER_TYPES: ProviderType[] = ['knock', 'postmark', 'loops']

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ProviderFormValues = {
  name: string
  type: ProviderType
  config: Record<string, string>
}

type ProviderFormProps = {
  initialValues: ProviderFormValues
  mode: 'create' | 'edit'
  onSubmit: (values: ProviderFormValues) => void
  isSaving?: boolean
  saveError?: string
  submitLabel?: string
  onCancel?: () => void
}

// ---------------------------------------------------------------------------
// Config field definitions per provider type
// ---------------------------------------------------------------------------

type ConfigField = {
  key: string
  label: string
  placeholder: string
  required: boolean
  /** Whether the field contains a secret value (default: true). Non-secret fields render as plain text. */
  secret?: boolean
}

const CONFIG_FIELDS: Record<ProviderType, ConfigField[]> = {
  knock: [
    { key: 'apiKey', label: 'API Key', placeholder: 'sk_...', required: true },
    { key: 'serviceToken', label: 'Service Token', placeholder: 'knock_st_...', required: true },
  ],
  postmark: [
    { key: 'serverToken', label: 'Server Token', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', required: true },
    { key: 'senderEmail', label: 'Sender Email', placeholder: 'noreply@yourcompany.com', required: true, secret: false },
  ],
  loops: [
    { key: 'apiKey', label: 'API Key', placeholder: 'Your Loops API key', required: true },
  ],
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ProviderForm({
  initialValues,
  mode,
  onSubmit,
  isSaving = false,
  saveError,
  submitLabel = 'Save Email Sender',
  onCancel,
}: ProviderFormProps) {
  const [name, setName] = useState(initialValues.name)
  const [type, setType] = useState<ProviderType>(initialValues.type)
  const [config, setConfig] = useState<Record<string, string>>(
    initialValues.config,
  )

  const fields = CONFIG_FIELDS[type]

  const isConfigValid =
    mode === 'edit' ||
    fields.every(
      (f) => !f.required || (config[f.key] ?? '').trim() !== '',
    )

  const isFormValid = name.trim() !== '' && isConfigValid

  function getConfigForApi(): Record<string, unknown> {
    const result: Record<string, unknown> = {}
    for (const field of fields) {
      const value = (config[field.key] ?? '').trim()
      if (value) result[field.key] = value
    }
    return result
  }

  const testMutation = useMutation({
    mutationFn: () =>
      testProviderFn({
        data: { type, config: getConfigForApi() },
      }),
  })

  function handleTypeChange(newType: string) {
    setType(newType as ProviderType)
    setConfig({})
    testMutation.reset()
  }

  function handleConfigChange(key: string, value: string) {
    setConfig((prev) => ({ ...prev, [key]: value }))
  }

  function handleSubmit() {
    onSubmit({ name: name.trim(), type, config })
  }

  return (
    <div className="space-y-5">
      <div>
        <label htmlFor="provider-name" className="mb-1.5 block text-sm font-medium text-foreground">
          Name <span className="text-destructive">*</span>
        </label>
        <Input
          id="provider-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="My Email Sender"
          autoFocus
        />
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-medium text-foreground">
          Type <span className="text-destructive">*</span>
        </label>
        <div className="grid grid-cols-3 gap-3">
          {PROVIDER_TYPES.map((t) => {
            const isSelected = type === t
            const isDisabled = mode === 'edit' && !isSelected
            return (
              <button
                key={t}
                type="button"
                disabled={isDisabled}
                onClick={() => handleTypeChange(t)}
                className={[
                  'flex items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors',
                  isSelected
                    ? 'border-primary/50 bg-primary/5'
                    : 'border-border hover:border-muted-foreground/30 hover:bg-muted/50',
                  isDisabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
                ].join(' ')}
              >
                <ServiceIcon type={t} size={28} />
                <span className="text-sm font-medium text-foreground">
                  {serviceLabel(t)}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {fields.map((field) => (
        <div key={field.key}>
          <label
            htmlFor={`config-${field.key}`}
            className="mb-1.5 block text-sm font-medium text-foreground"
          >
            {field.label}{' '}
            {mode === 'create' && field.required ? (
              <span className="text-destructive">*</span>
            ) : mode === 'edit' ? (
              <span className="font-normal text-muted-foreground">
                (leave blank to keep current)
              </span>
            ) : null}
          </label>
          <Input
            id={`config-${field.key}`}
            type={field.secret !== false ? 'password' : 'text'}
            value={config[field.key] ?? ''}
            onChange={(e) => handleConfigChange(field.key, e.target.value)}
            placeholder={
              mode === 'edit'
                ? 'Paste a new value to replace, or leave blank'
                : field.placeholder
            }
            className={field.secret !== false ? 'font-mono' : undefined}
          />
        </div>
      ))}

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
