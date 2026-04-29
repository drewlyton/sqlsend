import { createFileRoute, redirect } from '@tanstack/react-router'

// Providers now live under /settings. Redirect for stale links.
export const Route = createFileRoute('/providers/')({
  beforeLoad: () => {
    throw redirect({ to: '/settings' })
  },
})
