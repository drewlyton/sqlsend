import { ServerClient, Models } from 'postmark'
import type { PostmarkConfig } from './config'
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

/** Maximum messages per batch call to Postmark. */
const BATCH_SIZE = 500

/**
 * Postmark provider implementation.
 *
 * Uses the official `postmark` SDK to send template-based transactional
 * emails, list templates, introspect template variables, and test connectivity.
 *
 * Key features vs other providers:
 * - Native batch API (up to 500 per call)
 * - Template variable introspection by parsing Mustache `{{variable}}` syntax
 * - Requires a sender email address configured at the provider level
 *
 * @see https://postmarkapp.com/developer/api/templates-api
 */
export class PostmarkProvider implements SendProvider {
  private client: ServerClient
  private rateLimiter: ConcurrentRateLimiter

  constructor(private config: PostmarkConfig) {
    this.client = new ServerClient(config.serverToken.trim())
    this.rateLimiter = createRateLimiter('postmark')
  }

  /**
   * Verify the server token by fetching server info.
   */
  async testConnection(): Promise<TestResult> {
    const start = performance.now()

    try {
      await this.client.getServer()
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
   * List all standard templates from this Postmark server.
   * Paginates through all results (100 per page).
   * Uses the template alias as the ID when available (more readable),
   * falling back to the numeric TemplateId as a string.
   */
  async listTemplates(): Promise<TemplateInfo[]> {
    const templates: TemplateInfo[] = []
    let offset = 0
    const count = 100

    do {
      const res = await this.client.getTemplates({
        count,
        offset,
        templateType: Models.TemplateTypes.Standard,
      })

      for (const t of res.Templates) {
        templates.push({
          id: t.Alias || String(t.TemplateId),
          name: t.Name || t.Alias || String(t.TemplateId),
        })
      }

      // Stop if we've fetched all templates
      if (templates.length >= res.TotalCount || res.Templates.length < count) {
        break
      }

      offset += count
    } while (true)

    return templates
  }

  /**
   * Fetch template variables by parsing Mustache `{{variable}}` references
   * from the template's Subject, HtmlBody, and TextBody.
   *
   * Filters out Mustache block helpers (#each, #if, /each, /if, etc.)
   * and common Postmark built-in variables.
   */
  async getTemplateVariables(
    templateIdOrAlias: string,
  ): Promise<TemplateVariable[] | null> {
    try {
      const idOrAlias = isNumericId(templateIdOrAlias)
        ? Number(templateIdOrAlias)
        : templateIdOrAlias

      const template = await this.client.getTemplate(idOrAlias)
      const variables = new Set<string>()

      for (const content of [template.Subject, template.HtmlBody, template.TextBody]) {
        if (!content) continue
        for (const name of extractMustacheVariables(content)) {
          variables.add(name)
        }
      }

      return Array.from(variables).map(
        (name): TemplateVariable => ({
          name,
          required: false,
        }),
      )
    } catch {
      // Template not found or API error — fall back to manual variable entry
      return null
    }
  }

  /**
   * Send a single transactional email via Postmark template.
   */
  async send(params: SendParams): Promise<SendResult> {
    const recipientId = params.recipient.email

    try {
      const templateKey = isNumericId(params.templateId)
        ? { TemplateId: Number(params.templateId) }
        : { TemplateAlias: params.templateId }

      const response = await this.client.sendEmailWithTemplate({
        ...templateKey,
        From: this.config.senderEmail,
        To: params.recipient.email,
        TemplateModel: params.variables,
      })

      if (response.ErrorCode !== 0) {
        return {
          success: false,
          recipientId,
          error: `Postmark error ${response.ErrorCode}: ${response.Message}`,
        }
      }

      return {
        success: true,
        recipientId,
        providerMessageId: response.MessageID,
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
   * Send a batch of transactional emails using Postmark's native batch API.
   * Chunks into groups of 500 (Postmark's per-call limit).
   *
   * Each message in the batch response has its own ErrorCode, so individual
   * failures don't fail the entire batch.
   */
  async sendBatch(paramsList: SendParams[]): Promise<SendResult[]> {
    // Chunk into groups of BATCH_SIZE (500), then send chunks concurrently
    // via the rate limiter.
    const chunks: SendParams[][] = []
    for (let i = 0; i < paramsList.length; i += BATCH_SIZE) {
      chunks.push(paramsList.slice(i, i + BATCH_SIZE))
    }

    const chunkResults = await Promise.all(
      chunks.map(async (chunk) => {
        await this.rateLimiter.acquire()
        try {
          return await this.sendChunk(chunk)
        } finally {
          this.rateLimiter.release()
        }
      }),
    )

    return chunkResults.flat()
  }

  /**
   * Send a single chunk (up to 500 messages) via Postmark's native batch API.
   * Returns per-message results; individual failures don't fail the chunk.
   */
  private async sendChunk(chunk: SendParams[]): Promise<SendResult[]> {
    const messages = chunk.map((params) => {
      const templateKey = isNumericId(params.templateId)
        ? { TemplateId: Number(params.templateId) }
        : { TemplateAlias: params.templateId }

      return {
        ...templateKey,
        From: this.config.senderEmail,
        To: params.recipient.email,
        TemplateModel: params.variables,
      }
    })

    try {
      const responses = await this.client.sendEmailBatchWithTemplates(messages)
      const results: SendResult[] = []

      for (let j = 0; j < responses.length; j++) {
        const res = responses[j]!
        const params = chunk[j]!

        if (res.ErrorCode !== 0) {
          results.push({
            success: false,
            recipientId: params.recipient.email,
            error: `Postmark error ${res.ErrorCode}: ${res.Message}`,
          })
        } else {
          results.push({
            success: true,
            recipientId: params.recipient.email,
            providerMessageId: res.MessageID,
          })
        }
      }

      return results
    } catch (err) {
      // If the entire batch call fails, mark all messages as failed
      return chunk.map((params) => ({
        success: false,
        recipientId: params.recipient.email,
        error: err instanceof Error ? err.message : String(err),
      }))
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Check whether a template ID string is a numeric ID (vs an alias). */
function isNumericId(id: string): boolean {
  return /^\d+$/.test(id)
}

/**
 * Extract variable names from a Mustache template string.
 *
 * Matches `{{variable}}` and `{{object.property}}` patterns.
 * Filters out:
 * - Block helpers: `{{#each ...}}`, `{{#if ...}}`, `{{/each}}`, `{{/if}}`
 * - Comments: `{{! ... }}`
 * - Partials: `{{> ... }}`
 */
function extractMustacheVariables(template: string): Set<string> {
  const names = new Set<string>()

  // Match {{ variable }} or {{ object.property }}
  // Negative lookahead for #, /, !, > (block helpers, closers, comments, partials)
  const regex = /\{\{\s*(?![#/!>])([a-zA-Z_]\w*(?:\.\w+)*)\s*\}\}/g
  let match: RegExpExecArray | null

  while ((match = regex.exec(template)) !== null) {
    const fullName = match[1]!
    // Use the top-level name (e.g., "company" from "company.name")
    // since that's what the TemplateModel needs at the top level
    const topLevel = fullName.split('.')[0]!
    names.add(topLevel)
  }

  return names
}

function friendlyError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  const lower = message.toLowerCase()

  if (
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    lower.includes('invalid')
  ) {
    return `Authentication failed: check your server token. (${message})`
  }
  if (
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('network')
  ) {
    return `Could not connect to Postmark: check your network connection. (${message})`
  }

  return message
}
