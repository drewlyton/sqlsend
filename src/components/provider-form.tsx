import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { testProviderFn } from '#/functions/providers.functions'
import { CheckCircle, XCircle, Loader2 } from 'lucide-react'
import type { ProviderType } from '#/providers/types'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ProviderFormValues = {
  name: string
  type: ProviderType
  /** Provider-specific config values keyed by field name. */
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
}

const CONFIG_FIELDS: Record<ProviderType, ConfigField[]> = {
  knock: [
    {
      key: 'apiKey',
      label: 'API Key',
      placeholder: 'sk_...',
      required: true,
    },
    {
      key: 'serviceToken',
      label: 'Service Token',
      placeholder: 'knock_st_...',
      required: true,
    },
  ],
  postmark: [
    {
      key: 'serverToken',
      label: 'Server Token',
      placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
      required: true,
    },
  ],
  loops: [
    {
      key: 'apiKey',
      label: 'API Key',
      placeholder: 'Your Loops API key',
      required: true,
    },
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
  submitLabel = 'Save Email Provider',
  onCancel,
}: ProviderFormProps) {
  const [name, setName] = useState(initialValues.name)
  const [type, setType] = useState<ProviderType>(initialValues.type)
  const [config, setConfig] = useState<Record<string, string>>(
    initialValues.config,
  )

  const fields = CONFIG_FIELDS[type]

  // Check whether all required config fields are filled.
  // In edit mode, config fields are optional (empty = keep current).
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

  function handleTypeChange(newType: ProviderType) {
    setType(newType)
    // Reset config when switching types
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
      {/* Name */}
      <div>
        <label
          htmlFor="provider-name"
          className="block text-sm font-medium text-gray-700"
        >
          Name <span className="text-red-500">*</span>
        </label>
        <input
          id="provider-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="My Knock Email Provider"
          className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
        />
      </div>

      {/* Type */}
      <div>
        <label
          htmlFor="provider-type"
          className="block text-sm font-medium text-gray-700"
        >
          Type <span className="text-red-500">*</span>
        </label>
        <select
          id="provider-type"
          value={type}
          onChange={(e) => handleTypeChange(e.target.value as ProviderType)}
          disabled={mode === 'edit'}
          className={`mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none ${mode === 'edit' ? 'bg-gray-50' : ''}`}
        >
          <option value="knock">Knock</option>
          <option value="postmark">Postmark</option>
          <option value="loops">Loops</option>
        </select>
      </div>

      {/* Dynamic config fields */}
      {fields.map((field) => (
        <div key={field.key}>
          <label
            htmlFor={`config-${field.key}`}
            className="block text-sm font-medium text-gray-700"
          >
            {field.label}{' '}
            {mode === 'create' && field.required ? (
              <span className="text-red-500">*</span>
            ) : mode === 'edit' ? (
              <span className="text-gray-400 font-normal">
                (leave blank to keep current)
              </span>
            ) : null}
          </label>
          <input
            id={`config-${field.key}`}
            type="password"
            value={config[field.key] ?? ''}
            onChange={(e) => handleConfigChange(field.key, e.target.value)}
            placeholder={
              mode === 'edit'
                ? 'Paste a new value to replace, or leave blank'
                : field.placeholder
            }
            className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 font-mono text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
          />
        </div>
      ))}

      {/* Test result feedback */}
      {testMutation.isSuccess && (
        <div className="flex items-center gap-2 text-sm">
          {testMutation.data.success ? (
            <>
              <CheckCircle className="h-4 w-4 text-green-600" />
              <span className="text-green-700">
                Connected ({testMutation.data.latencyMs}ms)
              </span>
            </>
          ) : (
            <>
              <XCircle className="h-4 w-4 text-red-600" />
              <span className="text-red-700">{testMutation.data.error}</span>
            </>
          )}
        </div>
      )}
      {testMutation.isError && (
        <div className="flex items-center gap-2 text-sm">
          <XCircle className="h-4 w-4 text-red-600" />
          <span className="text-red-700">
            {testMutation.error instanceof Error
              ? testMutation.error.message
              : 'Test failed'}
          </span>
        </div>
      )}

      {/* Save error feedback */}
      {saveError && (
        <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {saveError}
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-3 pt-2">
        {mode === 'create' && (
          <button
            type="button"
            onClick={() => testMutation.mutate()}
            disabled={!isFormValid || testMutation.isPending}
            className="flex items-center gap-2 rounded border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {testMutation.isPending && (
              <Loader2 className="h-4 w-4 animate-spin" />
            )}
            Test Connection
          </button>
        )}

        <button
          type="button"
          onClick={handleSubmit}
          disabled={!isFormValid || isSaving}
          className="flex items-center gap-2 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitLabel}
        </button>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  )
}
