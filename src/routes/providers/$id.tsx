import { createFileRoute, redirect } from '@tanstack/react-router'

// Providers now live under /settings/providers. Redirect for stale links.
export const Route = createFileRoute('/providers/$id')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/settings/providers/$id', params: { id: params.id } })
  },
})
