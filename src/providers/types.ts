// ---------------------------------------------------------------------------
// Shared types for all send providers
// ---------------------------------------------------------------------------

/** Supported provider types. Extend this union as new providers are added. */
export type ProviderType = 'knock' | 'postmark' | 'loops'

/** The contract all send provider implementations must satisfy. */
export interface SendProvider {
  /** Trigger a send for a single recipient. */
  send(params: SendParams): Promise<SendResult>

  /**
   * Trigger sends for multiple recipients. Uses the provider's batch API
   * if available, falls back to sequential sends.
   */
  sendBatch(params: SendParams[]): Promise<SendResult[]>

  /**
   * Fetch required variables for a template/workflow. Returns `null` if
   * the provider API doesn't support introspection.
   */
  getTemplateVariables(templateId: string): Promise<TemplateVariable[] | null>

  /** Verify API key and connectivity. */
  testConnection(): Promise<TestResult>

  /**
   * Columns the query must return for this provider to identify recipients.
   * E.g., Knock needs `userId` + `email`, Postmark just needs `email`.
   * These are validated alongside template variables in the dry-run.
   */
  getRequiredRecipientColumns(): RecipientColumn[]

  /**
   * List available templates/workflows from the provider. Returns `null` if
   * the provider API doesn't support listing (caller should fall back to
   * manual text input).
   */
  listTemplates(): Promise<TemplateInfo[] | null>
}

export type SendParams = {
  /** Provider's template/workflow ID. */
  templateId: string
  /** The recipient of the send. */
  recipient: Recipient
  /** Template variables from the query row, mapped via columnMapping. */
  variables: Record<string, unknown>
}

export type Recipient = {
  /** External user ID (required for Knock). */
  id?: string
  /** Email address. */
  email: string
  /** Display name. */
  name?: string
}

export type SendResult = {
  success: boolean
  /** Who we tried to send to. */
  recipientId: string
  /** Provider's ID for the sent message (for tracking). */
  providerMessageId?: string
  error?: string
}

export type TemplateVariable = {
  /** Variable name expected by the template. */
  name: string
  required: boolean
  /** Type hint if the provider exposes it. */
  type?: 'string' | 'number' | 'boolean'
}

export type RecipientColumn = {
  /** Column name the query must return (e.g. "userId", "email"). */
  name: string
  /** Human-readable description shown in the UI. */
  description: string
}

export type TemplateInfo = {
  /** The template/workflow key used at send time (e.g. "trial-expiring-reminder"). */
  id: string
  /** Human-readable display name. */
  name: string
}

export type TestResult = {
  success: boolean
  error?: string
  latencyMs: number
}
