import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { testConnection } from '#/functions/connections.functions'
import { Loader2 } from 'lucide-react'
import { ServiceIcon, serviceLabel } from '#/components/service-icon'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Textarea } from '#/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { TestResult } from '#/components/test-result'
import type { ConnectionType } from '#/connectors/types'

// ---------------------------------------------------------------------------
// Connection type options for the card selector
// ---------------------------------------------------------------------------

const CONNECTION_TYPES: ConnectionType[] = ['bigquery', 'postgres']

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ConnectionFormValues = {
  name: string
  type: ConnectionType
  config: Record<string, string>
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
// Main form component
// ---------------------------------------------------------------------------

export function ConnectionForm({
  initialValues,
  devMode = false,
  mode,
  onSubmit,
  isSaving = false,
  saveError,
  submitLabel = 'Save Data Source',
  onCancel,
}: ConnectionFormProps) {
  const [name, setName] = useState(initialValues.name)
  const [type, setType] = useState<ConnectionType | ''>(initialValues.type || '')
  const [config, setConfig] = useState<Record<string, string>>(
    initialValues.config,
  )

  function updateConfig(key: string, value: string) {
    setConfig((prev) => ({ ...prev, [key]: value }))
  }

  // Strip empty strings from config before submitting
  function getCleanConfig(): Record<string, string> {
    const clean: Record<string, string> = {}
    for (const [key, value] of Object.entries(config)) {
      if (value.trim()) {
        clean[key] = value.trim()
      }
    }
    return clean
  }

  const isTypeSelected = type !== ''

  const isConfigValid = isTypeSelected && (
    type === 'bigquery'
      ? isBigQueryConfigValid(config, mode, devMode)
      : type === 'postgres'
        ? isPostgresConfigValid(config, mode, devMode)
        : false
  )

  const isFormValid = name.trim() !== '' && isConfigValid

  const testMutation = useMutation({
    mutationFn: () =>
      testConnection({
        data: { type: type as ConnectionType, config: getCleanConfig() },
      }),
  })

  function handleSubmit() {
    onSubmit({
      name: name.trim(),
      type: type as ConnectionType,
      config: getCleanConfig(),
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
          placeholder="My Data Source"
          autoFocus
        />
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-medium text-foreground">
          Type <span className="text-destructive">*</span>
        </label>
        <div className="grid grid-cols-2 gap-3">
          {CONNECTION_TYPES.map((t) => {
            const isSelected = type === t
            const isDisabled = mode === 'edit' && !isSelected
            return (
              <button
                key={t}
                type="button"
                disabled={isDisabled}
                onClick={() => {
                  if (mode === 'edit') return
                  setType(t)
                  setConfig({})
                  testMutation.reset()
                }}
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

      {/* Type-specific config fields */}
      {type === 'bigquery' && (
        <BigQueryConfigFields
          config={config}
          onUpdate={updateConfig}
          mode={mode}
          devMode={devMode}
        />
      )}
      {type === 'postgres' && (
        <PostgresConfigFields
          config={config}
          onUpdate={updateConfig}
          mode={mode}
          devMode={devMode}
        />
      )}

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
            Test Data Source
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

// ---------------------------------------------------------------------------
// BigQuery config fields
// ---------------------------------------------------------------------------

function BigQueryConfigFields({
  config,
  onUpdate,
  mode,
  devMode,
}: {
  config: Record<string, string>
  onUpdate: (key: string, value: string) => void
  mode: 'create' | 'edit'
  devMode: boolean
}) {
  const isKeyRequired = mode === 'create' && !devMode

  return (
    <>
      <div>
        <label htmlFor="projectId" className="mb-1.5 block text-sm font-medium text-foreground">
          Project ID <span className="text-destructive">*</span>
        </label>
        <Input
          id="projectId"
          type="text"
          value={config.projectId ?? ''}
          onChange={(e) => onUpdate('projectId', e.target.value)}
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
          value={config.serviceAccountKey ?? ''}
          onChange={(e) => onUpdate('serviceAccountKey', e.target.value)}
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
          value={config.defaultDataset ?? ''}
          onChange={(e) => onUpdate('defaultDataset', e.target.value)}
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
          value={config.location ?? ''}
          onChange={(e) => onUpdate('location', e.target.value)}
          placeholder="US"
        />
      </div>
    </>
  )
}

function isBigQueryConfigValid(
  config: Record<string, string>,
  mode: 'create' | 'edit',
  devMode: boolean,
): boolean {
  const isKeyRequired = mode === 'create' && !devMode
  return (
    (config.projectId ?? '').trim() !== '' &&
    (!isKeyRequired || (config.serviceAccountKey ?? '').trim() !== '')
  )
}

// ---------------------------------------------------------------------------
// PostgreSQL config fields
// ---------------------------------------------------------------------------

function PostgresConfigFields({
  config,
  onUpdate,
  mode,
  devMode,
}: {
  config: Record<string, string>
  onUpdate: (key: string, value: string) => void
  mode: 'create' | 'edit'
  devMode: boolean
}) {
  const isPasswordRequired = mode === 'create' && !devMode

  return (
    <>
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <div>
          <label htmlFor="host" className="mb-1.5 block text-sm font-medium text-foreground">
            Host <span className="text-destructive">*</span>
          </label>
          <Input
            id="host"
            type="text"
            value={config.host ?? ''}
            onChange={(e) => onUpdate('host', e.target.value)}
            placeholder="localhost"
          />
        </div>
        <div className="w-24">
          <label htmlFor="port" className="mb-1.5 block text-sm font-medium text-foreground">
            Port
          </label>
          <Input
            id="port"
            type="text"
            value={config.port ?? ''}
            onChange={(e) => onUpdate('port', e.target.value)}
            placeholder="5432"
          />
        </div>
      </div>

      <div>
        <label htmlFor="database" className="mb-1.5 block text-sm font-medium text-foreground">
          Database <span className="text-destructive">*</span>
        </label>
        <Input
          id="database"
          type="text"
          value={config.database ?? ''}
          onChange={(e) => onUpdate('database', e.target.value)}
          placeholder="my_database"
        />
      </div>

      <div>
        <label htmlFor="user" className="mb-1.5 block text-sm font-medium text-foreground">
          User <span className="text-destructive">*</span>
        </label>
        <Input
          id="user"
          type="text"
          value={config.user ?? ''}
          onChange={(e) => onUpdate('user', e.target.value)}
          placeholder="postgres"
        />
      </div>

      <div>
        <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-foreground">
          Password{' '}
          {isPasswordRequired ? (
            <span className="text-destructive">*</span>
          ) : mode === 'edit' ? (
            <span className="font-normal text-muted-foreground">
              (leave blank to keep current)
            </span>
          ) : (
            <span className="font-normal text-muted-foreground">
              (optional for local trust auth)
            </span>
          )}
        </label>
        <Input
          id="password"
          type="password"
          value={config.password ?? ''}
          onChange={(e) => onUpdate('password', e.target.value)}
          placeholder={
            mode === 'edit' ? 'Enter new password or leave blank' : ''
          }
        />
      </div>

      <div>
        <label htmlFor="ssl" className="mb-1.5 block text-sm font-medium text-foreground">
          SSL
        </label>
        <Select
          value={config.ssl ?? 'true'}
          onValueChange={(val) => val && onUpdate('ssl', val)}
        >
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="true">Enabled (recommended)</SelectItem>
            <SelectItem value="false">Disabled</SelectItem>
          </SelectContent>
        </Select>
        <p className="mt-1 text-xs text-muted-foreground">
          Disable for local development or non-TLS connections.
        </p>
      </div>
    </>
  )
}

function isPostgresConfigValid(
  config: Record<string, string>,
  mode: 'create' | 'edit',
  devMode: boolean,
): boolean {
  const isPasswordRequired = mode === 'create' && !devMode
  return (
    (config.host ?? '').trim() !== '' &&
    (config.database ?? '').trim() !== '' &&
    (config.user ?? '').trim() !== '' &&
    (!isPasswordRequired || (config.password ?? '').trim() !== '')
  )
}
