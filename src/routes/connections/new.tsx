import { createFileRoute, redirect } from '@tanstack/react-router'

// Connections now live under /settings/connections. Redirect for stale links.
export const Route = createFileRoute('/connections/new')({
  beforeLoad: () => {
    throw redirect({ to: '/settings/connections/new' })
  },
})
