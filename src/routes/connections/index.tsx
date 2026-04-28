import { createFileRoute, Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { listConnections } from '#/functions/connections.functions'

export const Route = createFileRoute('/connections/')({
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData({
      queryKey: ['connections'],
      queryFn: () => listConnections(),
    })
  },
  component: ConnectionsList,
})

function ConnectionsList() {
  const { data: connections = [] } = useQuery({
    queryKey: ['connections'],
    queryFn: () => listConnections(),
  })

  return (
    <div>
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold">Connections</h2>
        <Link
          to="/connections/new"
          className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          New Connection
        </Link>
      </div>

      {connections.length === 0 ? (
        <div className="mt-12 text-center text-gray-500">
          <p className="text-lg">No connections yet.</p>
          <p className="mt-1 text-sm">
            Add your first warehouse connection to get started.
          </p>
        </div>
      ) : (
        <table className="mt-6 w-full text-left text-sm">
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
                className="border-b border-gray-100 hover:bg-gray-50"
              >
                <td className="py-3">
                  <Link
                    to="/connections/$id"
                    params={{ id: conn.id }}
                    className="font-medium text-blue-600 hover:underline"
                  >
                    {conn.name}
                  </Link>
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
  )
}
