import { Knock } from '@knocklabs/node'
import type { KnockConfig } from './config'
import type {
  SendProvider,
  SendParams,
  SendResult,
  TemplateVariable,
  TestResult,
} from '../types'

export class KnockProvider implements SendProvider {
  private client: Knock

  constructor(private config: KnockConfig) {
    this.client = new Knock({ key: config.apiKey })
  }

  async testConnection(): Promise<TestResult> {
    const start = performance.now()
    try {
      // List workflows with a small page size to verify the API key works.
      await this.client.workflows.list({ pageSize: 1 })
      return {
        success: true,
        latencyMs: Math.round(performance.now() - start),
      }
    } catch (err) {
      return {
        success: false,
        error: friendlyError(err),
        latencyMs: Math.round(performance.now() - start),
      }
    }
  }

  async getTemplateVariables(_templateId: string): Promise<TemplateVariable[] | null> {
    // Knock's API does not reliably expose workflow variable schemas.
    // Return null so the user declares variables manually.
    return null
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
// Error message helpers
// ---------------------------------------------------------------------------

function friendlyError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  const lower = message.toLowerCase()

  if (lower.includes('unauthorized') || lower.includes('401') || lower.includes('invalid api key')) {
    return `Authentication failed: check your Knock API key. (${message})`
  }
  if (lower.includes('enotfound') || lower.includes('econnrefused') || lower.includes('network')) {
    return `Could not connect to Knock: check your network connection. (${message})`
  }

  return message
}
