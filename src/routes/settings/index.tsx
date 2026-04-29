import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { listConnections } from '#/functions/connections.functions'
import { listProviders } from '#/functions/providers.functions'

export const Route = createFileRoute('/settings/')({
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData({
        queryKey: ['connections'],
        queryFn: () => listConnections(),
      }),
      context.queryClient.ensureQueryData({
        queryKey: ['providers'],
        queryFn: () => listProviders(),
      }),
    ])
  },
  component: SettingsPage,
})

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

function SettingsPage() {
  const navigate = useNavigate()

  const { data: connections = [] } = useQuery({
    queryKey: ['connections'],
    queryFn: () => listConnections(),
  })

  const { data: providers = [] } = useQuery({
    queryKey: ['providers'],
    queryFn: () => listProviders(),
  })

  return (
    <div>
      <h2 className="text-2xl font-bold">Settings</h2>
      <p className="mt-1 text-sm text-gray-500">
        Manage your data connections and email providers.
      </p>

      {/* Connections */}
      <div className="mt-8">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">Data Connections</h3>
          <Link
            to="/settings/connections/new"
            className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            New Data Connection
          </Link>
        </div>

        {connections.length === 0 ? (
          <p className="mt-4 text-sm text-gray-500">
            No data connections yet. Add your first data connection to get
            started.
          </p>
        ) : (
          <table className="mt-4 w-full text-left text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-gray-500">
                <th className="pb-2 font-medium">Name</th>
                <th className="pb-2 font-medium">Type</th>
                <th className="pb-2 font-medium">Created</th>
              </tr>
            </thead>
            <tbody>
              {connections.map((conn) => (
                <tr
                  key={conn.id}
                  className="cursor-pointer border-b border-gray-100 hover:bg-gray-50"
                  onClick={() =>
                    navigate({
                      to: '/settings/connections/$id',
                      params: { id: conn.id },
                    })
                  }
                >
                  <td className="py-3 font-medium text-blue-600">
                    {conn.name}
                  </td>
                  <td className="py-3 capitalize">{conn.type}</td>
                  <td className="py-3 text-gray-500">
                    {new Date(conn.createdAt).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Providers */}
      <div className="mt-10">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">Email Providers</h3>
          <Link
            to="/settings/providers/new"
            className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            New Email Provider
          </Link>
        </div>

        {providers.length === 0 ? (
          <p className="mt-4 text-sm text-gray-500">
            No email providers yet. Add your first email provider to get started.
          </p>
        ) : (
          <table className="mt-4 w-full text-left text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-gray-500">
                <th className="pb-2 font-medium">Name</th>
                <th className="pb-2 font-medium">Type</th>
                <th className="pb-2 font-medium">Created</th>
              </tr>
            </thead>
            <tbody>
              {providers.map((prov) => (
                <tr
                  key={prov.id}
                  className="cursor-pointer border-b border-gray-100 hover:bg-gray-50"
                  onClick={() =>
                    navigate({
                      to: '/settings/providers/$id',
                      params: { id: prov.id },
                    })
                  }
                >
                  <td className="py-3 font-medium text-blue-600">
                    {prov.name}
                  </td>
                  <td className="py-3 capitalize">{prov.type}</td>
                  <td className="py-3 text-gray-500">
                    {new Date(prov.createdAt).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
