# Send Providers

## Purpose

Send Providers define a pluggable interface for triggering email sends through external platforms. Each provider implementation knows how to authenticate, trigger a send or workflow enrollment, and (where the API supports it) introspect what variables a template or workflow requires. The provider owns the template — SQLSend just passes data.

Implementations for v1: Knock, Postmark, Loops. Uses the provider's own SDK when available.

## Responsibilities

- **Define the provider interface** — the contract all send provider implementations must satisfy
- **Knock implementation** — enroll users in Knock workflows via Knock SDK
- **Postmark implementation** — send transactional emails via Postmark SDK
- **Loops implementation** — trigger sends via Loops API
- **Template variable introspection** — where possible, fetch what variables a template/workflow expects (used for dry-run validation)
- **Connection testing** — verify API key and connectivity work

## Public interface

### Provider interface

Every send provider implements this interface:

| Method | Signature | Description |
|--------|-----------|-------------|
| `send` | `(params: SendParams) → SendResult` | Trigger a send for a single recipient |
| `sendBatch` | `(params: SendParams[]) → SendResult[]` | Trigger sends for multiple recipients (uses batch API if available, falls back to sequential) |
| `getTemplateVariables` | `(templateId: string) → TemplateVariable[] \| null` | Fetch required variables for a template/workflow. Returns `null` if the provider API doesn't support introspection. |
| `testConnection` | `() → TestResult` | Verify API key and connectivity |

### Provider factory

| Function | Signature | Description |
|----------|-----------|-------------|
| `createProvider` | `(type: ProviderType, config: Record<string, unknown>) → SendProvider` | Factory that returns the right provider implementation based on type |

### Types

```typescript
type ProviderType = 'knock' | 'postmark' | 'loops' // extensible

interface SendProvider {
  send(params: SendParams): Promise<SendResult>
  sendBatch(params: SendParams[]): Promise<SendResult[]>
  getTemplateVariables(templateId: string): Promise<TemplateVariable[] | null>
  testConnection(): Promise<TestResult>
}

type SendParams = {
  templateId: string                  // Provider's template/workflow ID
  recipient: Recipient
  variables: Record<string, unknown>  // Template variables from query row, mapped via columnMapping
}

type Recipient = {
  id?: string         // External user ID (required for Knock)
  email: string       // Email address
  name?: string       // Display name
}

type SendResult = {
  success: boolean
  recipientId: string         // Who we tried to send to
  providerMessageId?: string  // Provider's ID for the sent message (for tracking)
  error?: string
}

type TemplateVariable = {
  name: string                              // Variable name expected by the template
  required: boolean
  type?: 'string' | 'number' | 'boolean'   // Type hint if the provider exposes it
}

type TestResult = {
  success: boolean
  error?: string
  latencyMs: number
}
```

### Provider-specific config shapes

```typescript
// Knock
type KnockConfig = {
  apiKey: string
  workflowId?: string  // Default workflow, can be overridden per job
}

// Postmark
type PostmarkConfig = {
  serverToken: string
}

// Loops
type LoopsConfig = {
  apiKey: string
}
```

## Dependencies

None. Send Providers is a leaf node. It only depends on external email services and their SDKs/APIs.

| External dependency | What | Package |
|---------------------|------|---------|
| Knock | Workflow enrollment | `@knocklabs/node` |
| Postmark | Transactional email | `postmark` |
| Loops | Transactional email | `loops` (or raw HTTP) |

## Internal design notes

**File layout:**

```
src/
  providers/
    types.ts              # SendProvider interface, shared types
    factory.ts            # createProvider factory function
    knock/
      index.ts            # KnockProvider class implementing SendProvider
      config.ts           # Knock-specific config validation (Zod schema)
    postmark/
      index.ts            # PostmarkProvider class
      config.ts
    loops/
      index.ts            # LoopsProvider class
      config.ts
```

**Knock implementation:**

- Uses `@knocklabs/node` SDK
- `send` → `knock.workflows.trigger(workflowId, { recipients, data })` — enrolls a user in a workflow
- `sendBatch` → Knock supports batch triggering natively
- `getTemplateVariables` → Knock API may expose workflow schema. If not, return `null` and fall back to user-declared variables.
- Recipient requires an `id` (Knock's user concept). The column mapping must include a column for user ID.

**Postmark implementation:**

- Uses `postmark` Node SDK
- `send` → `client.sendEmailWithTemplate({ TemplateId, To, TemplateModel })` — sends a single transactional email
- `sendBatch` → `client.sendEmailBatchWithTemplates([...])` — Postmark has native batch (up to 500 per call)
- `getTemplateVariables` → Postmark API exposes template content — could parse `{{variable}}` patterns from the template body. Or return `null` for v1.

**Loops implementation:**

- Uses `loops` SDK or raw HTTP (depending on SDK maturity)
- `send` → transactional send endpoint
- `sendBatch` → likely sequential sends unless Loops has a batch API
- `getTemplateVariables` → check if Loops API exposes this. Likely `null` for v1.

**Adding a new provider:**

1. Create `src/providers/<provider>/index.ts` implementing `SendProvider`
2. Add the type to `ProviderType` union
3. Add a case to the factory in `factory.ts`
4. No other components need to change

**Rate limiting:** Providers have rate limits (e.g., Postmark: 50/second, Knock: varies). The `sendBatch` implementation should respect these. Simple approach: use a configurable delay between batches. The Job Engine controls overall concurrency, but per-provider rate limiting lives here.

## Resolved decisions

- **Template variable introspection** — User always declares required variables when creating a job. If a provider API supports fetching template variables (e.g., Knock workflow schema), `getTemplateVariables` returns them to pre-fill the list as a convenience. If not supported, returns `null` and the user fills in variables manually. The interface is consistent regardless of provider capability.
- **Recipient ID requirements** — `email` is always required on `Recipient`. `id` is optional. Knock's implementation validates that `id` is present and returns a clear error if missing. The column mapping UI shows provider-specific required fields: Knock shows `id (required)` + `email (required)`, Postmark/Loops show just `email (required)`.
- **Webhook/callback support** — Out of scope for v1. The `providerMessageId` field on `SendResult` is kept so we can correlate delivery webhooks in the future.
- **Rate limit configuration** — Hardcoded sensible defaults per provider for v1 (e.g., Postmark: 40/second, Knock: 20/second). These live as constants in each provider implementation. Can be made configurable in the provider config UI later as an advanced setting.
