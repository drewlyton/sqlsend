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

import TanStackQueryDevtools from '../integrations/tanstack-query/devtools'
import { getAuthStatus } from '../functions/auth.functions'

import appCss from '../styles.css?url'

import type { QueryClient } from '@tanstack/react-query'

interface MyRouterContext {
  queryClient: QueryClient
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
  beforeLoad: async ({ location }) => {
    const { isAuthenticated } = await getAuthStatus()

    // Redirect unauthenticated users to /login
    if (!isAuthenticated && location.pathname !== '/login') {
      throw redirect({ to: '/login' })
    }

    // Redirect authenticated users away from /login
    if (isAuthenticated && location.pathname === '/login') {
      throw redirect({ to: '/' })
    }

    return { isAuthenticated }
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
})

function RootComponent() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const isLoginPage = pathname === '/login'

  if (isLoginPage) {
    return <Outlet />
  }

  return (
    <div className="flex min-h-screen">
      <aside className="w-56 shrink-0 border-r border-gray-200 bg-gray-50 p-4">
        <h1 className="mb-6 text-xl font-bold">SQLSend</h1>
        <nav className="flex flex-col gap-1 text-sm">
          <Link
            to="/"
            className="rounded px-2 py-1.5 hover:bg-gray-200"
            activeProps={{ className: 'rounded px-2 py-1.5 bg-gray-200 font-medium' }}
            activeOptions={{ exact: true }}
          >
            Dashboard
          </Link>
          {/* TODO: convert to <Link> once /connections route exists */}
          <a
            href="/connections"
            className="rounded px-2 py-1.5 hover:bg-gray-200"
          >
            Connections
          </a>
        </nav>
      </aside>

      <main className="flex-1 p-8">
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
      <body>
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
