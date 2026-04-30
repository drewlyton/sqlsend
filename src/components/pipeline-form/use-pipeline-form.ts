import { useState, useMemo, useEffect } from 'react'
import { useMutation } from '@tanstack/react-query'
import { previewQuery } from '#/functions/connections.functions'
import type { QueryPreviewResult } from '#/functions/connections.functions'
import {
  listTemplatesFn,
  getTemplateVariablesFn,
  getRecipientColumnsFn,
} from '#/functions/providers.functions'
import type { RedactedConnection } from '#/functions/connections.functions'
import type { RedactedProvider } from '#/functions/providers.functions'
import type { ColumnSchema } from '#/connectors/types'
import type { TemplateInfo } from '#/providers/types'

export interface PipelineFormInitialValues {
  connectionId: string
  sql: string
  providerId: string
  templateId: string
  jobName: string
  schedule: string
}

interface UsePipelineFormOptions {
  mode: 'create' | 'edit'
  connections: RedactedConnection[]
  providers: RedactedProvider[]
  initialValues?: PipelineFormInitialValues
}

export function usePipelineForm({
  mode,
  connections,
  providers,
  initialValues,
}: UsePipelineFormOptions) {
  // --- Form state ---
  const [connectionId, setConnectionId] = useState('')
  const [sql, setSql] = useState('')
  const [providerId, setProviderId] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [jobName, setJobName] = useState('')
  const [schedule, setSchedule] = useState('')

  // --- Initialize from existing values (edit mode) ---
  const [initialized, setInitialized] = useState(mode === 'create')
  useEffect(() => {
    if (initialValues && !initialized) {
      setConnectionId(initialValues.connectionId)
      setSql(initialValues.sql)
      setProviderId(initialValues.providerId)
      setTemplateId(initialValues.templateId)
      setJobName(initialValues.jobName)
      setSchedule(initialValues.schedule)
      setInitialized(true)
    }
  }, [initialValues, initialized])

  // --- Auto-select when only one option exists (create mode) ---
  useEffect(() => {
    if (mode === 'create' && connections.length === 1 && !connectionId) {
      setConnectionId(connections[0]!.id)
    }
  }, [mode, connections, connectionId])

  useEffect(() => {
    if (mode === 'create' && providers.length === 1 && !providerId) {
      setProviderId(providers[0]!.id)
    }
  }, [mode, providers, providerId])

  // --- SQL preview ---
  const preview = useMutation({
    mutationFn: (query: string) =>
      previewQuery({ data: { connectionId, sql: query } }),
  })

  useEffect(() => {
    if (!connectionId || !sql.trim()) {
      preview.reset()
      return
    }
    const timeout = setTimeout(() => {
      preview.mutate(sql)
    }, 1000)
    return () => clearTimeout(timeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionId, sql])

  const previewData = preview.data as QueryPreviewResult | undefined
  const previewColumns: ColumnSchema[] =
    previewData && 'columns' in previewData ? previewData.columns : []

  // --- Recipient columns ---
  const [recipientColumns, setRecipientColumns] = useState<string[]>([])

  useEffect(() => {
    if (!providerId) {
      setRecipientColumns([])
      return
    }
    getRecipientColumnsFn({ data: { providerId } })
      .then((cols) => setRecipientColumns(cols.map((c) => c.name)))
      .catch(() => setRecipientColumns([]))
  }, [providerId])

  // --- Template list (fetched eagerly when provider changes) ---
  const [templates, setTemplates] = useState<TemplateInfo[] | null>(null)
  const [templatesLoading, setTemplatesLoading] = useState(false)
  const [templatesError, setTemplatesError] = useState<string | null>(null)

  useEffect(() => {
    if (!providerId) {
      setTemplates(null)
      setTemplatesError(null)
      return
    }

    let cancelled = false
    setTemplatesLoading(true)
    setTemplatesError(null)

    listTemplatesFn({ data: { providerId } })
      .then((result) => {
        if (cancelled) return
        setTemplates(result)
        // In create mode, clear templateId when switching providers
        // (unless it's already in the new list)
        if (mode === 'create' && templateId) {
          if (result && !result.some((t) => t.id === templateId)) {
            setTemplateId('')
          }
        }
      })
      .catch((err) => {
        if (cancelled) return
        setTemplates(null)
        setTemplatesError(
          err instanceof Error ? err.message : 'Failed to load templates',
        )
      })
      .finally(() => {
        if (!cancelled) setTemplatesLoading(false)
      })

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerId])

  // --- Template variables ---
  const [templateVariables, setTemplateVariables] = useState<string[]>([])

  const templateVarsMutation = useMutation({
    mutationFn: ({ pId, tId }: { pId: string; tId: string }) =>
      getTemplateVariablesFn({ data: { providerId: pId, templateId: tId } }),
    onSuccess: (vars) => {
      setTemplateVariables(
        vars && vars.length > 0 ? vars.map((v) => v.name) : [],
      )
    },
  })

  useEffect(() => {
    if (!providerId || !templateId.trim()) {
      templateVarsMutation.reset()
      setTemplateVariables([])
      return
    }
    const timeout = setTimeout(() => {
      templateVarsMutation.mutate({ pId: providerId, tId: templateId })
    }, 500)
    return () => clearTimeout(timeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerId, templateId])

  // --- Derived: required variables (deduplicated) ---
  const requiredVariables = useMemo(() => {
    const seen = new Set<string>()
    const result: string[] = []
    for (const name of [...recipientColumns, ...templateVariables]) {
      if (!seen.has(name)) {
        seen.add(name)
        result.push(name)
      }
    }
    return result
  }, [recipientColumns, templateVariables])

  // --- Derived: auto-mapping ---
  const columnMapping = useMemo(() => {
    const mapping: Record<string, string> = {}
    for (const variable of requiredVariables) {
      const match = previewColumns.find(
        (col) => col.name.toLowerCase() === variable.toLowerCase(),
      )
      if (match) {
        mapping[match.name] = variable
      }
    }
    return mapping
  }, [requiredVariables, previewColumns])

  // --- Validation ---
  const isFormValid =
    jobName.trim() !== '' &&
    connectionId !== '' &&
    sql.trim() !== '' &&
    providerId !== '' &&
    templateId.trim() !== ''

  return {
    // State + setters
    connectionId,
    setConnectionId,
    sql,
    setSql,
    providerId,
    setProviderId,
    templateId,
    setTemplateId,
    jobName,
    setJobName,
    schedule,
    setSchedule,

    // Mutations
    preview,
    templateVarsMutation,

    // Template list
    templates,
    templatesLoading,
    templatesError,

    // Derived
    previewColumns,
    requiredVariables,
    columnMapping,
    isFormValid,
  }
}
