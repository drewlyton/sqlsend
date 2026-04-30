import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import {
  getAllProviders,
  getProviderById,
  insertProvider,
  updateProvider as updateProviderInDb,
  deleteProvider as deleteProviderInDb,
} from '#/db/queries/providers'
import type { Provider } from '#/db/queries/providers'
import { createProvider } from '#/providers/factory'
import { KnockConfigSchema } from '#/providers/knock/config'
import { PostmarkConfigSchema } from '#/providers/postmark/config'
import { LoopsConfigSchema } from '#/providers/loops/config'
import type { ProviderType, TemplateVariable, TemplateInfo, RecipientColumn } from '#/providers/types'

// ---------------------------------------------------------------------------
// Serializable response types
// ---------------------------------------------------------------------------

type JsonValue = string | number | boolean | null | undefined

/** Client-safe provider with config values redacted. */
export type RedactedProvider = Omit<Provider, 'config'> & {
  config: Record<string, JsonValue>
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Mask sensitive config values, keeping only a hint of the last 4 chars. */
function redactProvider(provider: Provider): RedactedProvider {
  const config: Record<string, JsonValue> = {}
  for (const [key, value] of Object.entries(provider.config)) {
    if (
      typeof value === 'string' &&
      (key === 'apiKey' || key === 'serverToken' || key === 'serviceToken')
    ) {
      config[key] =
        value.length > 4 ? `***${value.slice(-4)}` : '***'
    } else {
      config[key] = value as JsonValue
    }
  }
  return { ...provider, config }
}

/** Pick the right Zod config schema based on provider type. */
function getConfigSchema(type: string) {
  switch (type) {
    case 'knock':
      return KnockConfigSchema
    case 'postmark':
      return PostmarkConfigSchema
    case 'loops':
      return LoopsConfigSchema
    default:
      throw new Error(`Unsupported provider type: ${type}`)
  }
}

// ---------------------------------------------------------------------------
// Validation schemas
// ---------------------------------------------------------------------------

const ProviderTypeSchema = z.enum(['knock', 'postmark', 'loops'])

const CreateProviderSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  type: ProviderTypeSchema,
  config: z.record(z.string(), z.unknown()),
})

const UpdateProviderSchema = z.object({
  id: z.string().min(1, 'Provider ID is required'),
  name: z.string().min(1, 'Name is required').optional(),
  config: z.record(z.string(), z.unknown()).optional(),
})

const TestProviderSchema = z.object({
  type: ProviderTypeSchema,
  config: z.record(z.string(), z.unknown()),
})

const ListTemplatesSchema = z.object({
  providerId: z.string().min(1, 'Provider ID is required'),
})

const GetTemplateVariablesSchema = z.object({
  providerId: z.string().min(1, 'Provider ID is required'),
  templateId: z.string().min(1, 'Template ID is required'),
})

// ---------------------------------------------------------------------------
// Server functions
// ---------------------------------------------------------------------------

/**
 * List all providers (redacted).
 */
export const listProviders = createServerFn({ method: 'GET' }).handler(
  async (): Promise<RedactedProvider[]> => {
    const providers = getAllProviders()
    return providers.map(redactProvider)
  },
)

/**
 * Get a single provider by ID (redacted). Throws 404 if not found.
 */
export const getProvider = createServerFn({ method: 'GET' })
  .inputValidator((data: unknown) => {
    if (
      !data ||
      typeof data !== 'object' ||
      !('id' in data) ||
      typeof (data as { id: unknown }).id !== 'string'
    ) {
      throw new Error('id is required')
    }
    return { id: (data as { id: string }).id }
  })
  .handler(async ({ data }): Promise<RedactedProvider> => {
    const provider = getProviderById(data.id)
    if (!provider) {
      throw new Error('Email sender not found')
    }
    return redactProvider(provider)
  })

/**
 * Create a new provider. Validates input with Zod, persists to DB,
 * and returns the created provider (redacted).
 */
export const createProviderFn = createServerFn({ method: 'POST' })
  .inputValidator(CreateProviderSchema)
  .handler(async ({ data }): Promise<RedactedProvider> => {
    // Validate config against the provider-specific schema
    const configSchema = getConfigSchema(data.type)
    const configResult = configSchema.safeParse(data.config)
    if (!configResult.success) {
      throw new Error(`Invalid ${data.type} config: ${configResult.error.issues.map((i) => i.message).join('; ')}`)
    }

    const created = insertProvider({
      name: data.name,
      type: data.type,
      config: data.config as Record<string, unknown>,
    })
    return redactProvider(created)
  })

/**
 * Test a send provider connection using raw (unsaved) config from the form.
 * Returns the TestResult directly.
 */
export const testProviderFn = createServerFn({ method: 'POST' })
  .inputValidator(TestProviderSchema)
  .handler(async ({ data }) => {
    // Validate config against the provider-specific schema
    const configSchema = getConfigSchema(data.type)
    const configResult = configSchema.safeParse(data.config)
    if (!configResult.success) {
      throw new Error(`Invalid ${data.type} config: ${configResult.error.issues.map((i) => i.message).join('; ')}`)
    }

    const provider = createProvider(
      data.type as ProviderType,
      data.config as Record<string, unknown>,
    )
    return provider.testConnection()
  })

/**
 * Update an existing provider. Merges partial config fields into the
 * existing config so callers can update individual fields without
 * resending everything. Returns the updated provider (redacted).
 */
export const updateProviderFn = createServerFn({ method: 'POST' })
  .inputValidator(UpdateProviderSchema)
  .handler(async ({ data }): Promise<RedactedProvider> => {
    const existing = getProviderById(data.id)
    if (!existing) {
      throw new Error('Email sender not found')
    }

    // Merge incoming config fields into the existing config.
    // Omitted fields keep their current value.
    const mergedConfig = { ...existing.config }
    if (data.config) {
      for (const [key, value] of Object.entries(data.config)) {
        // Skip empty strings — keep the existing value
        if (typeof value === 'string' && value === '') continue
        mergedConfig[key] = value
      }
    }

    const updated = updateProviderInDb(data.id, {
      ...(data.name ? { name: data.name } : {}),
      config: mergedConfig,
    })

    return redactProvider(updated)
  })

/**
 * Soft-delete a provider.
 */
export const deleteProviderFn = createServerFn({ method: 'POST' })
  .inputValidator((data: unknown) => {
    if (
      !data ||
      typeof data !== 'object' ||
      !('id' in data) ||
      typeof (data as { id: unknown }).id !== 'string'
    ) {
      throw new Error('id is required')
    }
    return { id: (data as { id: string }).id }
  })
  .handler(async ({ data }): Promise<void> => {
    deleteProviderInDb(data.id)
  })

/**
 * Test a saved provider's connection using its real (unredacted) config
 * from the DB. Use this from the provider detail page where only the
 * provider ID is available (config is redacted on the client).
 */
export const testSavedProviderFn = createServerFn({ method: 'POST' })
  .inputValidator((data: unknown) => {
    if (
      !data ||
      typeof data !== 'object' ||
      !('id' in data) ||
      typeof (data as { id: unknown }).id !== 'string'
    ) {
      throw new Error('id is required')
    }
    return { id: (data as { id: string }).id }
  })
  .handler(async ({ data }) => {
    const provider = getProviderById(data.id)
    if (!provider) {
      throw new Error('Email sender not found')
    }

    const sendProvider = createProvider(
      provider.type as ProviderType,
      provider.config,
    )
    return sendProvider.testConnection()
  })

/**
 * List available templates/workflows from a saved provider. Returns the
 * template list if the provider supports listing, or null if not.
 */
export const listTemplatesFn = createServerFn({ method: 'POST' })
  .inputValidator(ListTemplatesSchema)
  .handler(async ({ data }): Promise<TemplateInfo[] | null> => {
    const provider = getProviderById(data.providerId)
    if (!provider) {
      throw new Error('Email sender not found')
    }

    const sendProvider = createProvider(
      provider.type as ProviderType,
      provider.config,
    )

    return await sendProvider.listTemplates()
  })

/**
 * Fetch template variables from a saved provider. Returns the variables
 * if the provider supports introspection, or null if not.
 */
export const getTemplateVariablesFn = createServerFn({ method: 'POST' })
  .inputValidator(GetTemplateVariablesSchema)
  .handler(async ({ data }): Promise<TemplateVariable[] | null> => {
    const provider = getProviderById(data.providerId)
    if (!provider) {
      throw new Error('Email sender not found')
    }

    const sendProvider = createProvider(
      provider.type as ProviderType,
      provider.config,
    )

    return await sendProvider.getTemplateVariables(data.templateId)
  })

/**
 * Get the required recipient columns for a saved provider.
 * Synchronous per provider type — just needs the provider ID to look up the type.
 */
export const getRecipientColumnsFn = createServerFn({ method: 'GET' })
  .inputValidator((data: unknown) => {
    if (
      !data ||
      typeof data !== 'object' ||
      !('providerId' in data) ||
      typeof (data as { providerId: unknown }).providerId !== 'string'
    ) {
      throw new Error('providerId is required')
    }
    return { providerId: (data as { providerId: string }).providerId }
  })
  .handler(async ({ data }): Promise<RecipientColumn[]> => {
    const provider = getProviderById(data.providerId)
    if (!provider) {
      throw new Error('Email sender not found')
    }

    const sendProvider = createProvider(
      provider.type as ProviderType,
      provider.config,
    )

    return sendProvider.getRequiredRecipientColumns()
  })
