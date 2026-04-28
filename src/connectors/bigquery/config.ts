import { z } from 'zod'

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

export type BigQueryConfig = z.infer<typeof BigQueryConfigSchema>

/**
 * Validate and parse a raw config object into a typed BigQueryConfig.
 * Throws a descriptive error if validation fails.
 */
export function validateBigQueryConfig(config: unknown): BigQueryConfig {
  const result = BigQueryConfigSchema.safeParse(config)
  if (result.success) {
    return result.data
  }

  const messages = result.error.issues.map((i) => i.message).join('; ')
  throw new Error(`Invalid BigQuery config: ${messages}`)
}
