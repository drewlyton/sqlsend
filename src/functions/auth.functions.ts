import crypto from 'node:crypto'
import { createServerFn } from '@tanstack/react-start'
import { useSession, clearSession } from '@tanstack/react-start/server'
import { getSessionConfig } from '#/lib/session'
import type { SessionData } from '#/lib/session'
import { getSetting, setSetting } from '#/db/queries/settings'
import { isDevMode } from '#/lib/env'

/**
 * Resolve the admin password from (in order of priority):
 * 1. SQLSEND_ADMIN_PASSWORD env var
 * 2. Persisted setting in SQLite
 * 3. Auto-generate, persist, and log to stdout
 */
function resolveAdminPassword(): string {
  // 1. Env var takes priority
  const envPassword = process.env.SQLSEND_ADMIN_PASSWORD
  if (envPassword) {
    return envPassword
  }

  // 2. Check persisted setting
  const stored = getSetting('admin_password')
  if (stored) {
    return stored
  }

  // 3. Generate, persist, and log
  const generated = crypto.randomBytes(16).toString('hex')
  setSetting('admin_password', generated)
  console.log(
    `Generated admin password: ${generated}. Set SQLSEND_ADMIN_PASSWORD to use your own.`,
  )
  return generated
}

/**
 * Check whether the current request has an authenticated session.
 * Called by the root route's `beforeLoad` on every navigation.
 */
export const getAuthStatus = createServerFn({ method: 'GET' }).handler(
  async () => {
    const session = await useSession<SessionData>(getSessionConfig())
    return {
      isAuthenticated: session.data.isAuthenticated === true,
      devMode: isDevMode,
    }
  },
)

/**
 * Validate the admin password and create an authenticated session.
 */
export const login = createServerFn({ method: 'POST' })
  .inputValidator((data: unknown) => {
    if (
      !data ||
      typeof data !== 'object' ||
      !('password' in data) ||
      typeof (data as { password: unknown }).password !== 'string'
    ) {
      throw new Error('password is required')
    }
    return { password: (data as { password: string }).password }
  })
  .handler(async ({ data }) => {
    const adminPassword = resolveAdminPassword()

    if (data.password !== adminPassword) {
      return { success: false as const, error: 'Invalid password' }
    }

    const session = await useSession<SessionData>(getSessionConfig())
    await session.update({ isAuthenticated: true })

    return { success: true as const }
  })

/**
 * Destroy the session cookie, logging the user out.
 */
export const logout = createServerFn({ method: 'POST' }).handler(async () => {
  await clearSession(getSessionConfig())
  return { success: true }
})
