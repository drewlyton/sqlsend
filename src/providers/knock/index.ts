import { Knock } from '@knocklabs/node'
import type { KnockConfig } from './config'
import type {
  SendProvider,
  SendParams,
  SendResult,
  TemplateVariable,
  TestResult,
} from '../types'

const MANAGEMENT_API_BASE = 'https://control.knock.app/v1'
const KNOCK_ENVIRONMENT = 'production'

export class KnockProvider implements SendProvider {
  private client: Knock
  private serviceToken: string

  constructor(private config: KnockConfig) {
    this.client = new Knock({ apiKey: config.apiKey.trim() })
    this.serviceToken = config.serviceToken.trim()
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
   * Fetch template variables from the Knock Management API by reading
   * the workflow's `trigger_data_json_schema`.
   *
   * Returns `TemplateVariable[]` if the workflow has a JSON schema configured,
   * or `null` if no schema is defined (user must declare variables manually).
   *
   * @param workflowKey — the Knock workflow key (e.g. "trial-expiring-reminder")
   */
  async getTemplateVariables(
    workflowKey: string,
  ): Promise<TemplateVariable[] | null> {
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

    const workflow = (await res.json()) as {
      trigger_data_json_schema?: {
        properties?: Record<string, { type?: string }>
        required?: string[]
      }
    }

    const schema = workflow.trigger_data_json_schema
    if (!schema || !schema.properties) {
      // No schema configured on this workflow — fall back to manual entry.
      return null
    }

    const requiredSet = new Set(schema.required ?? [])

    return Object.entries(schema.properties).map(
      ([name, prop]): TemplateVariable => ({
        name,
        required: requiredSet.has(name),
        type: mapJsonSchemaType(prop.type),
      }),
    )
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
    // Knock supports batch triggering, but for simplicity in v1 we
    // iterate sequentially. Can be optimized later with Knock's bulk API.
    const results: SendResult[] = []
    for (const params of paramsList) {
      results.push(await this.send(params))
    }
    return results
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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
