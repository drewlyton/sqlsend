import { createFileRoute, redirect } from '@tanstack/react-router'

// Connections now live under /settings/connections. Redirect for stale links.
export const Route = createFileRoute('/connections/$id')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/settings/connections/$id', params: { id: params.id } })
  },
})
