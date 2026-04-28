import { z } from 'zod'

// ---------------------------------------------------------------------------
// Loops provider config schema
// ---------------------------------------------------------------------------

export const LoopsConfigSchema = z.object({
  apiKey: z.string().min(1, 'API key is required'),
})

export type LoopsConfig = z.infer<typeof LoopsConfigSchema>

/**
 * Validate and parse a raw config object into a typed LoopsConfig.
 * Throws a descriptive error if validation fails.
 */
export function validateLoopsConfig(config: unknown): LoopsConfig {
  const result = LoopsConfigSchema.safeParse(config)
  if (result.success) {
    return result.data
  }

  const messages = result.error.issues.map((i) => i.message).join('; ')
  throw new Error(`Invalid Loops config: ${messages}`)
}
