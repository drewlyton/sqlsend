import { z } from 'zod'

// ---------------------------------------------------------------------------
// Production schema — password is required
// ---------------------------------------------------------------------------

export const PostgresConfigSchema = z.object({
  host: z.string().min(1, 'Host is required'),
  port: z
    .string()
    .optional()
    .default('5432')
    .refine((val) => /^\d+$/.test(val), { message: 'Port must be a number' }),
  database: z.string().min(1, 'Database name is required'),
  user: z.string().min(1, 'User is required'),
  password: z.string().min(1, 'Password is required'),
  ssl: z.string().optional().default('true'),
})

// ---------------------------------------------------------------------------
// Dev mode schema — password is optional (for local trust auth)
// ---------------------------------------------------------------------------

export const PostgresConfigSchemaDevMode = z.object({
  host: z.string().min(1, 'Host is required'),
  port: z
    .string()
    .optional()
    .default('5432')
    .refine((val) => /^\d+$/.test(val), { message: 'Port must be a number' }),
  database: z.string().min(1, 'Database name is required'),
  user: z.string().min(1, 'User is required'),
  password: z.string().optional().default(''),
  ssl: z.string().optional().default('true'),
})

// ---------------------------------------------------------------------------
// Shared types and helpers
// ---------------------------------------------------------------------------

export type PostgresConfig = {
  host: string
  port?: string
  database: string
  user: string
  password?: string
  ssl?: string
}

/** Pick the correct schema based on whether dev mode is active. */
export function getPostgresConfigSchema(devMode: boolean) {
  return devMode ? PostgresConfigSchemaDevMode : PostgresConfigSchema
}

/**
 * Validate and parse a raw config object into a typed PostgresConfig.
 * Throws a descriptive error if validation fails.
 */
export function validatePostgresConfig(
  config: unknown,
  devMode = false,
): PostgresConfig {
  const schema = getPostgresConfigSchema(devMode)
  const result = schema.safeParse(config)
  if (result.success) {
    return result.data
  }

  const messages = result.error.issues.map((i) => i.message).join('; ')
  throw new Error(`Invalid PostgreSQL config: ${messages}`)
}
