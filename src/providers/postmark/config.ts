import { z } from 'zod'

// ---------------------------------------------------------------------------
// Postmark provider config schema
// ---------------------------------------------------------------------------

export const PostmarkConfigSchema = z.object({
  serverToken: z.string().min(1, 'Server token is required'),
  senderEmail: z
    .string()
    .min(1, 'Sender email is required')
    .email('Must be a valid email address (e.g. noreply@yourcompany.com)'),
})

export type PostmarkConfig = z.infer<typeof PostmarkConfigSchema>

/**
 * Validate and parse a raw config object into a typed PostmarkConfig.
 * Throws a descriptive error if validation fails.
 */
export function validatePostmarkConfig(config: unknown): PostmarkConfig {
  const result = PostmarkConfigSchema.safeParse(config)
  if (result.success) {
    return result.data
  }

  const messages = result.error.issues.map((i) => i.message).join('; ')
  throw new Error(`Invalid Postmark config: ${messages}`)
}
