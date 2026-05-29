import { Knock } from '@knocklabs/node'
import type { KnockConfig } from './config'
import type {
  SendProvider,
  SendParams,
  SendResult,
  TemplateVariable,
  TemplateInfo,
  TestResult,
  RecipientColumn,
} from '../types'
import { createRateLimiter, type ConcurrentRateLimiter } from '../rate-limiter'

const MANAGEMENT_API_BASE = 'https://control.knock.app/v1'
const KNOCK_ENVIRONMENT = 'production'

export class KnockProvider implements SendProvider {
  private client: Knock
  private serviceToken: string
  private rateLimiter: ConcurrentRateLimiter

  constructor(private config: KnockConfig) {
    this.client = new Knock({ apiKey: config.apiKey.trim() })
    this.serviceToken = config.serviceToken.trim()
    this.rateLimiter = createRateLimiter('knock')
  }

  /**
   * Test both credentials:
   * 1. Service token — GET /v1/workflows via Management API
   * 2. API key — list users via regular API
   */
  async testConnection(): Promise<TestResult> {
    const start = performance.now()

    // 1. Test service token against Management API
    try {
      const res = await fetch(
        `${MANAGEMENT_API_BASE}/workflows?environment=${KNOCK_ENVIRONMENT}&limit=1`,
        {
          headers: { Authorization: `Bearer ${this.serviceToken}` },
        },
      )
      if (!res.ok) {
        const body = await res.text().catch(() => '')
        const hint =
          res.status === 400
            ? ' Check that you pasted the service token (starts with knock_st_), not the API key.'
            : ''
        return {
          success: false,
          error: `Service token failed (${res.status}): ${body || res.statusText}.${hint}`,
          latencyMs: Math.round(performance.now() - start),
        }
      }
    } catch (err) {
      return {
        success: false,
        error: `Service token failed: ${friendlyError(err)}`,
        latencyMs: Math.round(performance.now() - start),
      }
    }

    // 2. Test API key against regular API
    try {
      await this.client.users.list({ page_size: 1 })
    } catch (err) {
      return {
        success: false,
        error: `API key failed: ${friendlyError(err)}`,
        latencyMs: Math.round(performance.now() - start),
      }
    }

    return {
      success: true,
      latencyMs: Math.round(performance.now() - start),
    }
  }

  /**
   * List all workflows from the Knock Management API.
   */
  async listTemplates(): Promise<TemplateInfo[]> {
    const res = await fetch(
      `${MANAGEMENT_API_BASE}/workflows?environment=${KNOCK_ENVIRONMENT}&limit=100`,
      {
        headers: { Authorization: `Bearer ${this.serviceToken}` },
      },
    )

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(
        `Failed to list workflows (${res.status}): ${body || res.statusText}`,
      )
    }

    const data = (await res.json()) as {
      entries: Array<{ key: string; name: string }>
    }

    return data.entries.map((w) => ({
      id: w.key,
      name: w.name || w.key,
    }))
  }

  /**
   * Fetch template variables from the Knock Management API by reading
   * the workflow's `trigger_data_json_schema`.
   *
   * Returns `TemplateVariable[]` if the workflow has a JSON schema configured,
   * or `null` if no schema is defined (user must declare variables manually).
   *
   * @param workflowKey — the Knock workflow key (e.g. "trial-expiring-reminder")
   */
  getRequiredRecipientColumns(): RecipientColumn[] {
    return [
      { name: 'userId', description: 'Knock user ID' },
      { name: 'email', description: 'Recipient email address' },
    ]
  }

   async getTemplateVariables(
    workflowKey: string,
  ): Promise<TemplateVariable[] | null> {
    const workflow = await this.fetchWorkflow(workflowKey)

    // Strategy 1: Use trigger_data_json_schema if configured (typed + required info)
    const schema = workflow.trigger_data_json_schema
    if (schema && schema.properties && Object.keys(schema.properties).length > 0) {
      const requiredSet = new Set(schema.required ?? [])
      return Object.entries(schema.properties).map(
        ([name, prop]): TemplateVariable => ({
          name,
          required: requiredSet.has(name),
          type: mapJsonSchemaType(prop.type),
        }),
      )
    }

    // Strategy 2: Parse {{ data.X }} references from step templates
    // Works for code-based templates (html_body, markdown_body, subject, etc.)
    const dataVarNames = extractDataVariables(workflow.steps ?? [])

    // Strategy 3: Fetch referenced email layouts and scan their content
    // Handles visual editor templates where the {{ data.* }} references
    // live in the layout HTML rather than inline step template fields.
    const layoutKeys = collectLayoutKeys(workflow.steps ?? [])
    for (const layoutKey of layoutKeys) {
      const layoutVars = await this.fetchLayoutVariables(layoutKey)
      for (const name of layoutVars) {
        dataVarNames.add(name)
      }
    }

    if (dataVarNames.size > 0) {
      return Array.from(dataVarNames).map(
        (name): TemplateVariable => ({
          name,
          required: false,
        }),
      )
    }

    return null
  }

  /**
   * Fetch a workflow definition from the Management API.
   */
  private async fetchWorkflow(workflowKey: string): Promise<KnockWorkflow> {
    const res = await fetch(
      `${MANAGEMENT_API_BASE}/workflows/${encodeURIComponent(workflowKey)}?environment=${KNOCK_ENVIRONMENT}`,
      {
        headers: { Authorization: `Bearer ${this.serviceToken}` },
      },
    )

    if (res.status === 404) {
      throw new Error(`Workflow not found: "${workflowKey}"`)
    }

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(
        `Failed to fetch workflow (${res.status}): ${body || res.statusText}`,
      )
    }

    return (await res.json()) as KnockWorkflow
  }

  /**
   * Fetch an email layout from the Management API and extract
   * {{ data.X }} variable references from its HTML and text content.
   */
  private async fetchLayoutVariables(layoutKey: string): Promise<Set<string>> {
    const res = await fetch(
      `${MANAGEMENT_API_BASE}/email_layouts/${encodeURIComponent(layoutKey)}?environment=${KNOCK_ENVIRONMENT}`,
      {
        headers: { Authorization: `Bearer ${this.serviceToken}` },
      },
    )

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      console.log(`[DEBUG] layout fetch failed (${res.status}):`, body)
      return new Set()
    }

    const layout = (await res.json()) as {
      html_layout?: string
      text_layout?: string
    }
    const names = new Set<string>()

    for (const content of [layout.html_layout, layout.text_layout]) {
      if (!content) continue
      for (const name of extractLiquidVariables(content)) {
        names.add(name)
      }
    }

    return names
  }

  async send(params: SendParams): Promise<SendResult> {
    const recipientId = params.recipient.id ?? params.recipient.email

    try {
      if (!params.recipient.id) {
        throw new Error(
          'Knock requires a recipient ID. Map a query column to the recipient "id" field.',
        )
      }

      const response = await this.client.workflows.trigger(params.templateId, {
        recipients: [params.recipient.id],
        data: params.variables,
      })

      return {
        success: true,
        recipientId,
        providerMessageId: response.workflow_run_id,
      }
    } catch (err) {
      return {
        success: false,
        recipientId,
        error: err instanceof Error ? err.message : String(err),
      }
    }
  }

  async sendBatch(paramsList: SendParams[]): Promise<SendResult[]> {
    // Knock's workflows.trigger API accepts multiple recipients but only
    // a single shared `data` object. Since each row has unique template
    // variables, we must make individual calls. Sends execute concurrently
    // up to the rate limiter's concurrency limit.
    const results: SendResult[] = new Array(paramsList.length)

    await Promise.all(
      paramsList.map(async (params, i) => {
        await this.rateLimiter.acquire()
        try {
          results[i] = await this.send(params)
        } finally {
          this.rateLimiter.release()
        }
      }),
    )

    return results
  }
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type KnockWorkflow = {
  trigger_data_json_schema?: {
    properties?: Record<string, { type?: string }>
    required?: string[]
  }
  steps?: KnockStep[]
}

type KnockStep = {
  template?: Record<string, unknown>
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Collect unique layout keys from workflow steps.
 * Steps using Knock's visual editor reference a layout via
 * `template.settings.layout_key`.
 */
function collectLayoutKeys(steps: KnockStep[]): Set<string> {
  const keys = new Set<string>()
  for (const step of steps) {
    const settings = step.template?.settings
    if (
      settings &&
      typeof settings === 'object' &&
      'layout_key' in (settings as Record<string, unknown>)
    ) {
      const key = (settings as Record<string, unknown>).layout_key
      if (typeof key === 'string' && key) {
        keys.add(key)
      }
    }
  }
  return keys
}

/**
 * Extract data variable references from workflow step templates.
 * Recursively scans all string values in template objects.
 */
function extractDataVariables(steps: KnockStep[]): Set<string> {
  const names = new Set<string>()

  function scanValue(value: unknown): void {
    if (typeof value === 'string') {
      for (const name of extractLiquidVariables(value)) {
        names.add(name)
      }
    } else if (Array.isArray(value)) {
      for (const item of value) scanValue(item)
    } else if (value && typeof value === 'object') {
      for (const v of Object.values(value)) scanValue(v)
    }
  }

  for (const step of steps) {
    if (step.template) scanValue(step.template)
  }

  return names
}

/**
 * Extract trigger data variable names from a Liquid template string.
 *
 * Matches both patterns:
 *   - `{{ data.varName }}` — explicit data namespace (used in code-based templates)
 *   - `{{ varName }}`      — bare variable (used in email layouts)
 *
 * Filters out Knock built-in variables:
 *   - `content` (layout insertion point)
 *   - `recipient.*`, `actor.*`, `vars.*`, `tenant.*` (Knock system namespaces)
 *   - `timestamp`, `workflow` and other known Knock globals
 *
 * Handles Liquid filters: `{{ varName | default: "..." }}` correctly extracts `varName`.
 */
const KNOCK_BUILTINS = new Set([
  'content',
  'timestamp',
  'workflow',
])
const KNOCK_NAMESPACES = ['recipient', 'actor', 'vars', 'tenant', 'brand']

function extractLiquidVariables(template: string): Set<string> {
  const names = new Set<string>()

  // Pattern: {{ data.varName ... }} — explicit data namespace
  const dataRegex = /\{\{\s*data\.(\w+)/g
  let match: RegExpExecArray | null
  while ((match = dataRegex.exec(template)) !== null) {
    names.add(match[1]!)
  }

  // Pattern: {{ varName ... }} — bare variables (not namespaced)
  const bareRegex = /\{\{\s*(\w+)/g
  while ((match = bareRegex.exec(template)) !== null) {
    const name = match[1]!
    // Skip Knock builtins and namespaced variables
    if (KNOCK_BUILTINS.has(name)) continue
    if (KNOCK_NAMESPACES.some((ns) => name === ns)) continue
    // Skip 'data' itself (we handle data.X above)
    if (name === 'data') continue
    names.add(name)
  }

  return names
}

/** Map a JSON Schema type string to our TemplateVariable type. */
function mapJsonSchemaType(
  jsonType?: string,
): 'string' | 'number' | 'boolean' | undefined {
  switch (jsonType) {
    case 'string':
      return 'string'
    case 'number':
    case 'integer':
      return 'number'
    case 'boolean':
      return 'boolean'
    default:
      return undefined
  }
}

function friendlyError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  const lower = message.toLowerCase()

  if (
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    lower.includes('invalid api key')
  ) {
    return `Authentication failed: check your credentials. (${message})`
  }
  if (
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('network')
  ) {
    return `Could not connect to Knock: check your network connection. (${message})`
  }

  return message
}
