import { LoopsClient, APIError } from 'loops'
import type { LoopsConfig } from './config'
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

/**
 * Loops provider implementation.
 *
 * Uses the official `loops` SDK to send transactional emails,
 * list templates, introspect template variables, and test connectivity.
 *
 * @see https://loops.so/docs/api-reference
 */
export class LoopsProvider implements SendProvider {
  private client: LoopsClient
  private rateLimiter: ConcurrentRateLimiter

  constructor(private config: LoopsConfig) {
    this.client = new LoopsClient(config.apiKey.trim())
    this.rateLimiter = createRateLimiter('loops')
  }

  /**
   * Verify the API key by calling the Loops test endpoint.
   */
  async testConnection(): Promise<TestResult> {
    const start = performance.now()

    try {
      await this.client.testApiKey()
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

  getRequiredRecipientColumns(): RecipientColumn[] {
    return [
      { name: 'email', description: 'Recipient email address' },
    ]
  }

  /**
   * List all published transactional emails from Loops.
   * Paginates through all pages (up to 50 per page).
   */
  async listTemplates(): Promise<TemplateInfo[]> {
    const templates: TemplateInfo[] = []
    let cursor: string | undefined

    // Paginate through all transactional emails
    do {
      const res = await this.client.getTransactionalEmails({
        perPage: 50,
        ...(cursor ? { cursor } : {}),
      })

      for (const item of res.data) {
        templates.push({
          id: item.id,
          name: item.name ?? item.id,
        })
      }

      cursor = res.pagination.nextCursor ?? undefined
    } while (cursor)

    return templates
  }

  /**
   * Fetch template variables for a transactional email.
   *
   * Loops exposes `dataVariables` (an array of variable name strings) on each
   * transactional email. We fetch the list and find the matching template.
   *
   * Returns `null` if the template is not found (may be unpublished or deleted).
   */
  async getTemplateVariables(
    templateId: string,
  ): Promise<TemplateVariable[] | null> {
    let cursor: string | undefined

    do {
      const res = await this.client.getTransactionalEmails({
        perPage: 50,
        ...(cursor ? { cursor } : {}),
      })

      const template = res.data.find((t) => t.id === templateId)
      if (template) {
        if (!template.dataVariables || template.dataVariables.length === 0) {
          return []
        }
        return template.dataVariables.map(
          (name): TemplateVariable => ({
            name,
            // Loops doesn't expose required vs optional distinction
            required: false,
          }),
        )
      }

      cursor = res.pagination.nextCursor ?? undefined
    } while (cursor)

    // Template not found in any page — likely unpublished or deleted
    return null
  }

  /**
   * Send a single transactional email via Loops.
   */
  async send(params: SendParams): Promise<SendResult> {
    const recipientId = params.recipient.email

    try {
      await this.client.sendTransactionalEmail({
        transactionalId: params.templateId,
        email: params.recipient.email,
        dataVariables: params.variables as Record<string, string | number>,
      })

      return {
        success: true,
        recipientId,
        // Loops does not return a message ID
      }
    } catch (err) {
      return {
        success: false,
        recipientId,
        error: err instanceof Error ? err.message : String(err),
      }
    }
  }

  /**
   * Send transactional emails to multiple recipients concurrently
   * with rate limiting. Loops does not have a batch API, so each
   * message is an individual API call gated by the rate limiter.
   */
  async sendBatch(paramsList: SendParams[]): Promise<SendResult[]> {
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
// Helpers
// ---------------------------------------------------------------------------

function friendlyError(err: unknown): string {
  if (err instanceof APIError) {
    const status = err.statusCode
    const detail = err.json
      ? JSON.stringify(err.json)
      : err.rawBody ?? err.message

    if (status === 401) {
      return `Authentication failed: check your API key. (${detail})`
    }
    return `Loops API error (${status}): ${detail}`
  }

  const message = err instanceof Error ? err.message : String(err)
  const lower = message.toLowerCase()

  if (
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('network')
  ) {
    return `Could not connect to Loops: check your network connection. (${message})`
  }

  return message
}
