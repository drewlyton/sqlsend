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
import { useQuery } from '@tanstack/react-query'
import { Loader2, Plus, Settings, Zap } from 'lucide-react'

import TanStackQueryDevtools from '../integrations/tanstack-query/devtools'
import { getAuthStatus } from '../functions/auth.functions'
import { listJobs } from '../functions/jobs.functions'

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

/** Max jobs to show in the sidebar before showing "View all". */
const SIDEBAR_JOB_LIMIT = 10

function RootComponent() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const isLoginPage = pathname === '/login'

  const { data: jobs = [] } = useQuery({
    queryKey: ['jobs'],
    queryFn: () => listJobs(),
    // Don't fetch on the login page
    enabled: !isLoginPage,
  })

  if (isLoginPage) {
    return <Outlet />
  }

  const visibleJobs = jobs.slice(0, SIDEBAR_JOB_LIMIT)
  const hasMore = jobs.length > SIDEBAR_JOB_LIMIT

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="shrink-0 border-b border-gray-200 bg-gray-50 px-4 py-6 md:w-56 md:border-b-0 md:border-r md:py-8">
        <nav className="text-sm">
          {/* Jobs section */}
          <div>
            <Link
              to="/"
              className="flex items-center gap-2 rounded px-2 py-1.5 font-medium text-gray-700 hover:bg-gray-200"
              activeProps={{
                className:
                  'flex items-center gap-2 rounded px-2 py-1.5 font-medium text-gray-900 bg-gray-200',
              }}
              activeOptions={{ exact: true }}
            >
              <Zap className="h-4 w-4" />
              Pipelines
            </Link>

            {/* Individual pipeline links */}
            <div className="mt-1 flex flex-col gap-0.5">
              {visibleJobs.map((job) => {
                const isActive =
                  pathname === `/jobs/${job.id}` ||
                  pathname.startsWith(`/jobs/${job.id}/`)

                return (
                  <Link
                    key={job.id}
                    to="/jobs/$id"
                    params={{ id: job.id }}
                    className={`truncate rounded px-2 py-1 text-xs ${
                      isActive
                        ? 'bg-gray-200 font-medium text-gray-900'
                        : 'text-gray-500 hover:bg-gray-100 hover:text-gray-700'
                    }`}
                  >
                    {job.name}
                  </Link>
                )
              })}

              {hasMore && (
                <Link
                  to="/"
                  className="px-2 py-1 text-xs text-gray-400 hover:text-gray-600"
                >
                  View all &rarr;
                </Link>
              )}

              <Link
                to="/jobs/new"
                className="mt-0.5 flex items-center gap-1 rounded px-2 py-1 text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-700"
              >
                <Plus className="h-3 w-3" />
                New Pipeline
              </Link>
            </div>
          </div>

          {/* Settings link */}
          <div className="mt-4">
            <Link
              to="/settings"
              className="flex items-center gap-2 rounded px-2 py-1.5 text-gray-700 hover:bg-gray-200"
              activeProps={{
                className:
                  'flex items-center gap-2 rounded px-2 py-1.5 font-medium text-gray-900 bg-gray-200',
              }}
            >
              <Settings className="h-4 w-4" />
              Settings
            </Link>
          </div>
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
