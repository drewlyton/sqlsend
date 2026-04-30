import { Loader2, RefreshCw, CheckCircle, XCircle, Database, Send, Play } from 'lucide-react'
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
import { Badge } from '#/components/ui/badge'
import { Separator } from '#/components/ui/separator'
import { QueryPreview } from '#/components/query-preview'
import { SchedulePicker } from '#/components/schedule-picker'
import { usePipelineForm } from './use-pipeline-form'
import type { PipelineFormInitialValues } from './use-pipeline-form'
import type { RedactedConnection } from '#/functions/connections.functions'
import type { RedactedProvider } from '#/functions/providers.functions'

interface PipelineFormProps {
  mode: 'create' | 'edit'
  connections: RedactedConnection[]
  providers: RedactedProvider[]
  initialValues?: PipelineFormInitialValues
  onSubmit: (values: {
    name: string
    connectionId: string
    providerId: string
    sql: string
    templateId: string
    columnMapping: Record<string, string>
    requiredVariables: string[]
    schedule: string | null
  }) => void
  submitLabel: string
  isPending: boolean
  submitError?: Error | null
  /** Extra actions rendered next to the submit button (e.g. Cancel). */
  extraActions?: React.ReactNode
}

export function PipelineForm({
  mode,
  connections,
  providers,
  initialValues,
  onSubmit,
  submitLabel,
  isPending,
  submitError,
  extraActions,
}: PipelineFormProps) {
  const form = usePipelineForm({ mode, connections, providers, initialValues })

  function handleSubmit() {
    onSubmit({
      name: form.jobName.trim(),
      connectionId: form.connectionId,
      providerId: form.providerId,
      sql: form.sql.trim(),
      templateId: form.templateId.trim(),
      columnMapping: form.columnMapping,
      requiredVariables: form.requiredVariables,
      schedule: form.schedule.trim() || null,
    })
  }

  const selectedConnection = connections.find((c) => c.id === form.connectionId)
  const selectedProvider = providers.find((p) => p.id === form.providerId)

  return (
    <div className="space-y-6">
      {/* Pipeline Name — first input, autofocused */}
      <div>
        <label htmlFor="jobName" className="mb-1.5 block text-sm font-medium text-foreground">
          Pipeline Name <span className="text-destructive">*</span>
        </label>
        <Input
          id="jobName"
          type="text"
          value={form.jobName}
          onChange={(e) => form.setJobName(e.target.value)}
          placeholder="Trial Expiring Reminder"
          autoFocus
        />
      </div>

      <Separator />

      {/* Section 1: Connection + SQL */}
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-foreground">
            <Database className="h-3.5 w-3.5 text-muted-foreground" />
            Data Source <span className="text-destructive">*</span>
          </label>
          <Select
            value={form.connectionId}
            onValueChange={(v) => form.setConnectionId(v ?? '')}
            disabled={connections.length <= 1}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Select a data source...">
                {selectedConnection ? (
                  <span className="inline-flex items-center gap-1.5">
                    <ServiceIcon type={selectedConnection.type} size={14} />
                    {selectedConnection.name}
                  </span>
                ) : undefined}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {connections.map((conn) => (
                <SelectItem key={conn.id} value={conn.id}>
                  <ServiceIcon type={conn.type} size={14} />
                  {conn.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label htmlFor="sql" className="mb-1.5 block text-sm font-medium text-foreground">
            SQL Query <span className="text-destructive">*</span>
          </label>
          <Textarea
            id="sql"
            value={form.sql}
            onChange={(e) => form.setSql(e.target.value)}
            placeholder="SELECT email, first_name, trial_end_date FROM users WHERE ..."
            rows={6}
            className="font-mono"
          />
          <Button
            variant="outline"
            size="xs"
            className="mt-2"
            onClick={() => form.preview.mutate(form.sql)}
            disabled={!form.connectionId || !form.sql.trim() || form.preview.isPending}
          >
            {form.preview.isPending ? (
              <Loader2 className="animate-spin" data-icon="inline-start" />
            ) : (
              <Play data-icon="inline-start" />
            )}
            Run query
          </Button>
        </div>

        <QueryPreview
          preview={form.preview}
          sql={form.sql}
          canRerun={!!form.connectionId && !!form.sql.trim()}
        />
      </div>

      <Separator />

      {/* Section 2: Provider + Template */}
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-foreground">
            <Send className="h-3.5 w-3.5 text-muted-foreground" />
            Email Sender <span className="text-destructive">*</span>
          </label>
          <Select
            value={form.providerId}
            onValueChange={(v) => form.setProviderId(v ?? '')}
            disabled={providers.length <= 1}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Select an email sender...">
                {selectedProvider ? (
                  <span className="inline-flex items-center gap-1.5">
                    <ServiceIcon type={selectedProvider.type} size={14} />
                    {selectedProvider.name}
                  </span>
                ) : undefined}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {providers.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  <ServiceIcon type={p.type} size={14} />
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label htmlFor="templateId" className="mb-1.5 block text-sm font-medium text-foreground">
            Template / Workflow ID <span className="text-destructive">*</span>
          </label>

          {/* Select dropdown when provider supports listing templates */}
          {form.templates ? (
            <Select
              value={form.templateId}
              onValueChange={(v) => form.setTemplateId(v ?? '')}
              disabled={form.templatesLoading || form.templates.length === 0}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder={
                  form.templatesLoading
                    ? 'Loading templates...'
                    : form.templates.length === 0
                      ? 'No templates found'
                      : 'Select a template...'
                } />
              </SelectTrigger>
              <SelectContent>
                {form.templates.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}{t.name !== t.id ? ` (${t.id})` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            /* Fallback text input when provider doesn't support listing */
            <Input
              id="templateId"
              type="text"
              value={form.templateId}
              onChange={(e) => form.setTemplateId(e.target.value)}
              placeholder="e.g. trial-expiring-reminder"
            />
          )}

          {form.templatesLoading && (
            <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" />
              Loading templates...
            </span>
          )}
          {form.templatesError && (
            <p className="mt-1 text-xs text-destructive">
              Failed to load templates: {form.templatesError}
            </p>
          )}
          {form.templateVarsMutation.isPending && (
            <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" />
              Fetching variables...
            </span>
          )}
          {form.templateVarsMutation.isError && (
            <p className="mt-1 text-xs text-destructive">
              Failed to fetch variables:{' '}
              {form.templateVarsMutation.error instanceof Error
                ? form.templateVarsMutation.error.message
                : 'Unknown error'}
            </p>
          )}
        </div>

        {/* Template variable pills (3-way: green/red/gray) */}
        {form.requiredVariables.length > 0 && (
          <div>
            <div className="flex items-center gap-2">
              <label className="block text-sm font-medium text-foreground">
                Template Variables
              </label>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() =>
                  form.templateVarsMutation.mutate({
                    pId: form.providerId,
                    tId: form.templateId,
                  })
                }
                disabled={
                  !form.providerId ||
                  !form.templateId.trim() ||
                  form.templateVarsMutation.isPending
                }
                title="Re-fetch variables"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {form.requiredVariables.map((name) => {
                const isMapped = Object.values(form.columnMapping).includes(name)
                const hasPreview = form.previewColumns.length > 0
                const isSatisfied = hasPreview && isMapped

                return (
                  <Badge
                    key={name}
                    variant="outline"
                    className={
                      isSatisfied
                        ? 'border-success/30 text-success'
                        : hasPreview
                          ? 'border-destructive/30 text-destructive'
                          : 'border-border text-muted-foreground'
                    }
                  >
                    {isSatisfied ? (
                      <CheckCircle className="h-3 w-3" />
                    ) : hasPreview ? (
                      <XCircle className="h-3 w-3" />
                    ) : null}
                    {name}
                  </Badge>
                )
              })}
            </div>

            <VariableWarning
              requiredVariables={form.requiredVariables}
              columnMapping={form.columnMapping}
              hasPreview={form.previewColumns.length > 0}
            />
          </div>
        )}
      </div>

      <Separator />

      {/* Schedule */}
      <div>
        <label htmlFor="schedule" className="mb-1.5 block text-sm font-medium text-foreground">
          Schedule{' '}
          <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <SchedulePicker
          id="schedule"
          value={form.schedule}
          onChange={form.setSchedule}
        />
      </div>

      {submitError && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {submitError instanceof Error
            ? submitError.message
            : 'An error occurred'}
        </div>
      )}

      <div className="flex gap-3">
        <Button
          onClick={handleSubmit}
          disabled={!form.isFormValid || isPending}
        >
          {isPending && <Loader2 className="animate-spin" data-icon="inline-start" />}
          {submitLabel}
        </Button>
        {extraActions}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Internal sub-component
// ---------------------------------------------------------------------------

function VariableWarning({
  requiredVariables,
  columnMapping,
  hasPreview,
}: {
  requiredVariables: string[]
  columnMapping: Record<string, string>
  hasPreview: boolean
}) {
  const unmet = requiredVariables.filter(
    (name) => !(hasPreview && Object.values(columnMapping).includes(name)),
  )

  if (unmet.length === 0) return null

  if (!hasPreview) {
    return (
      <p className="mt-2 text-xs text-muted-foreground">
        Run a query preview above to check if these variables can be satisfied
        by your query columns.
      </p>
    )
  }

  return (
    <p className="mt-2 text-xs text-destructive">
      {unmet.length === 1
        ? `"${unmet[0]}" doesn't match any query column. Update your SQL to return a column with this name.`
        : `${unmet.length} variables don't match any query columns. Update your SQL to return columns matching these names.`}
    </p>
  )
}
