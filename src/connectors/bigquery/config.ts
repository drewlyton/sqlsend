import { z } from 'zod'

// ---------------------------------------------------------------------------
// Production schema — serviceAccountKey is required and must be valid JSON
// ---------------------------------------------------------------------------

export const BigQueryConfigSchema = z.object({
  projectId: z.string().min(1, 'Project ID is required'),
  serviceAccountKey: z
    .string()
    .min(1, 'Service account key is required')
    .refine(
      (val) => {
        try {
          JSON.parse(val)
          return true
        } catch {
          return false
        }
      },
      { message: 'Service account key must be valid JSON' },
    ),
  defaultDataset: z.string().optional(),
  location: z.string().optional().default('US'),
})

// ---------------------------------------------------------------------------
// Dev mode schema — serviceAccountKey is optional (uses ADC when omitted)
// ---------------------------------------------------------------------------

const serviceAccountKeyOptional = z
  .string()
  .refine(
    (val) => {
      if (!val) return true // empty is OK in dev — will use ADC
      try {
        JSON.parse(val)
        return true
      } catch {
        return false
      }
    },
    { message: 'Service account key must be valid JSON if provided' },
  )
  .optional()

export const BigQueryConfigSchemaDevMode = z.object({
  projectId: z.string().min(1, 'Project ID is required'),
  serviceAccountKey: serviceAccountKeyOptional,
  defaultDataset: z.string().optional(),
  location: z.string().optional().default('US'),
})

// ---------------------------------------------------------------------------
// Shared types and helpers
// ---------------------------------------------------------------------------

/**
 * Config type that covers both production (key required) and dev mode
 * (key optional). The Zod schema enforces the correct variant at runtime.
 */
export type BigQueryConfig = {
  projectId: string
  serviceAccountKey?: string
  defaultDataset?: string
  location?: string
}

/** Pick the correct schema based on whether dev mode is active. */
export function getBigQueryConfigSchema(devMode: boolean) {
  return devMode ? BigQueryConfigSchemaDevMode : BigQueryConfigSchema
}

/**
 * Validate and parse a raw config object into a typed BigQueryConfig.
 * Throws a descriptive error if validation fails.
 */
export function validateBigQueryConfig(
  config: unknown,
  devMode = false,
): BigQueryConfig {
  const schema = getBigQueryConfigSchema(devMode)
  const result = schema.safeParse(config)
  if (result.success) {
    return result.data
  }

  const messages = result.error.issues.map((i) => i.message).join('; ')
  throw new Error(`Invalid BigQuery config: ${messages}`)
}
