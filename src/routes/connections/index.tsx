import { createFileRoute, redirect } from '@tanstack/react-router'

// Connections now live under /settings. Redirect for stale links.
export const Route = createFileRoute('/connections/')({
  beforeLoad: () => {
    throw redirect({ to: '/settings' })
  },
})
