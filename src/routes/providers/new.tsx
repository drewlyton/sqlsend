import { createFileRoute, redirect } from '@tanstack/react-router'

// Providers now live under /settings/providers. Redirect for stale links.
export const Route = createFileRoute('/providers/new')({
  beforeLoad: () => {
    throw redirect({ to: '/settings/providers/new' })
  },
})
