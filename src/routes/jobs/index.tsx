import { createFileRoute, redirect } from '@tanstack/react-router'

// Jobs list now lives at the root (/). Redirect /jobs → / for any stale links.
export const Route = createFileRoute('/jobs/')({
  beforeLoad: () => {
    throw redirect({ to: '/' })
  },
})
