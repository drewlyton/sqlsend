import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useRouterState,
} from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'
import { redirect } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'

import TanStackQueryDevtools from '../integrations/tanstack-query/devtools'
import { getAuthStatus } from '../functions/auth.functions'

import appCss from '../styles.css?url'

import type { QueryClient } from '@tanstack/react-query'

interface MyRouterContext {
  queryClient: QueryClient
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
  beforeLoad: async ({ location }) => {
    const { isAuthenticated, devMode } = await getAuthStatus()

    // Redirect unauthenticated users to /login
    if (!isAuthenticated && location.pathname !== '/login') {
      throw redirect({ to: '/login' })
    }

    // Redirect authenticated users away from /login
    if (isAuthenticated && location.pathname === '/login') {
      throw redirect({ to: '/' })
    }

    return { isAuthenticated, devMode }
  },
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'SQLSend' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  component: RootComponent,
  shellComponent: RootDocument,
  pendingComponent: RootPending,
  errorComponent: RootError,
})

function RootPending() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
    </div>
  )
}

function RootError({ error, reset }: { error: Error; reset?: () => void }) {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="max-w-sm text-center">
        <h2 className="text-lg font-semibold text-gray-900">
          Something went wrong
        </h2>
        <p className="mt-2 text-sm text-gray-500">
          {error.message || 'An unexpected error occurred.'}
        </p>
        {reset && (
          <button
            type="button"
            onClick={reset}
            className="mt-4 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Try again
          </button>
        )}
      </div>
    </div>
  )
}

function RootComponent() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const isLoginPage = pathname === '/login'

  if (isLoginPage) {
    return <Outlet />
  }

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      {/* Sidebar — stacks on small screens, sidebar on md+ */}
      <aside className="shrink-0 border-b border-gray-200 bg-gray-50 p-4 md:w-56 md:border-b-0 md:border-r">
        <div className="flex items-center justify-between md:block">
          <h1 className="text-xl font-bold">SQLSend</h1>
        </div>
        <nav className="mt-4 flex gap-1 text-sm md:mt-6 md:flex-col">
          <Link
            to="/"
            className="rounded px-2 py-1.5 hover:bg-gray-200"
            activeProps={{
              className: 'rounded px-2 py-1.5 bg-gray-200 font-medium',
            }}
            activeOptions={{ exact: true }}
          >
            Dashboard
          </Link>
          <Link
            to="/connections"
            className="rounded px-2 py-1.5 hover:bg-gray-200"
            activeProps={{
              className: 'rounded px-2 py-1.5 bg-gray-200 font-medium',
            }}
          >
            Connections
          </Link>
          <Link
            to="/providers"
            className="rounded px-2 py-1.5 hover:bg-gray-200"
            activeProps={{
              className: 'rounded px-2 py-1.5 bg-gray-200 font-medium',
            }}
          >
            Providers
          </Link>
          <Link
            to="/jobs"
            className="rounded px-2 py-1.5 hover:bg-gray-200"
            activeProps={{
              className: 'rounded px-2 py-1.5 bg-gray-200 font-medium',
            }}
          >
            Jobs
          </Link>
        </nav>
      </aside>

      <main className="flex-1 p-6 md:p-8">
        <Outlet />
      </main>
    </div>
  )
}

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="bg-white text-gray-900 antialiased">
        {children}
        <TanStackDevtools
          config={{ position: 'bottom-right' }}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
            TanStackQueryDevtools,
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}
