import { createServerFn } from '@tanstack/react-start'
import { useSession, clearSession } from '@tanstack/react-start/server'
import { getSessionConfig } from '#/lib/session'
import type { SessionData } from '#/lib/session'

/**
 * Check whether the current request has an authenticated session.
 * Called by the root route's `beforeLoad` on every navigation.
 */
export const getAuthStatus = createServerFn({ method: 'GET' }).handler(
  async () => {
    const session = await useSession<SessionData>(getSessionConfig())
    return { isAuthenticated: session.data.isAuthenticated === true }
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
    const adminPassword = process.env.SQLSEND_ADMIN_PASSWORD
    if (!adminPassword) {
      return {
        success: false as const,
        error:
          'SQLSEND_ADMIN_PASSWORD is not set. Configure it to enable login.',
      }
    }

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
