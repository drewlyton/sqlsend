import { z } from 'zod'

// ---------------------------------------------------------------------------
// Knock provider config schema
// ---------------------------------------------------------------------------

export const KnockConfigSchema = z.object({
  apiKey: z.string().min(1, 'API key is required'),
  serviceToken: z.string().min(1, 'Service token is required'),
})

export type KnockConfig = z.infer<typeof KnockConfigSchema>

/**
 * Validate and parse a raw config object into a typed KnockConfig.
 * Throws a descriptive error if validation fails.
 */
export function validateKnockConfig(config: unknown): KnockConfig {
  const result = KnockConfigSchema.safeParse(config)
  if (result.success) {
    return result.data
  }

  const messages = result.error.issues.map((i) => i.message).join('; ')
  throw new Error(`Invalid Knock config: ${messages}`)
}
