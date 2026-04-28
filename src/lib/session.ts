import { createHash } from 'node:crypto'
import type { SessionConfig } from '@tanstack/start-server-core'

export type SessionData = {
  isAuthenticated: boolean
}

const SEVEN_DAYS_IN_SECONDS = 60 * 60 * 24 * 7

/**
 * Derive a 64-char hex string from the admin password using SHA-256.
 * This guarantees the session encryption password meets the 32-char minimum
 * required by H3's session sealing, regardless of the admin password length.
 *
 * If the admin password changes, all existing sessions are automatically
 * invalidated (they can't be decrypted with the new key).
 */
function deriveSessionSecret(adminPassword: string): string {
  return createHash('sha256').update(adminPassword).digest('hex')
}

/**
 * Build the session config for TanStack Start's built-in session API.
 *
 * Falls back to 'admin' when `SQLSEND_ADMIN_PASSWORD` is not set.
 */
export function getSessionConfig(): SessionConfig {
  const adminPassword = process.env.SQLSEND_ADMIN_PASSWORD || 'admin'

  return {
    password: deriveSessionSecret(adminPassword),
    name: 'sqlsend_session',
    maxAge: SEVEN_DAYS_IN_SECONDS,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
      path: '/',
    },
  }
}
