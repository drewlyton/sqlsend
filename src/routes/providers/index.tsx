import { createFileRoute, Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { listProviders } from '#/functions/providers.functions'

export const Route = createFileRoute('/providers/')({
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData({
      queryKey: ['providers'],
      queryFn: () => listProviders(),
    })
  },
  component: ProvidersList,
})

function ProvidersList() {
  const { data: providers = [] } = useQuery({
    queryKey: ['providers'],
    queryFn: () => listProviders(),
  })

  return (
    <div>
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold">Providers</h2>
        <Link
          to="/providers/new"
          className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          New Provider
        </Link>
      </div>

      {providers.length === 0 ? (
        <div className="mt-12 text-center text-gray-500">
          <p className="text-lg">No providers yet.</p>
          <p className="mt-1 text-sm">
            Add your first send provider to get started.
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
            {providers.map((provider) => (
              <tr
                key={provider.id}
                className="border-b border-gray-100 hover:bg-gray-50"
              >
                <td className="py-3">
                  <Link
                    to="/providers/$id"
                    params={{ id: provider.id }}
                    className="font-medium text-blue-600 hover:underline"
                  >
                    {provider.name}
                  </Link>
                </td>
                <td className="py-3 capitalize">{provider.type}</td>
                <td className="py-3 text-gray-500">
                  {new Date(provider.createdAt).toLocaleDateString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
