import { createFileRoute, Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { listJobs } from '#/functions/jobs.functions'
import { listConnections } from '#/functions/connections.functions'
import { listProviders } from '#/functions/providers.functions'

export const Route = createFileRoute('/jobs/')({
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData({
        queryKey: ['jobs'],
        queryFn: () => listJobs(),
      }),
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
  component: JobsList,
})

function JobsList() {
  const { data: jobs = [] } = useQuery({
    queryKey: ['jobs'],
    queryFn: () => listJobs(),
  })

  const { data: connections = [] } = useQuery({
    queryKey: ['connections'],
    queryFn: () => listConnections(),
  })

  const { data: providers = [] } = useQuery({
    queryKey: ['providers'],
    queryFn: () => listProviders(),
  })

  const connectionMap = new Map(connections.map((c) => [c.id, c.name]))
  const providerMap = new Map(providers.map((p) => [p.id, p.name]))

  return (
    <div>
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold">Jobs</h2>
        <Link
          to="/jobs/new"
          className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          New Job
        </Link>
      </div>

      {jobs.length === 0 ? (
        <div className="mt-12 text-center text-gray-500">
          <p className="text-lg">No jobs yet.</p>
          <p className="mt-1 text-sm">
            Create your first job to start sending.
          </p>
        </div>
      ) : (
        <table className="mt-6 w-full text-left text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-gray-500">
              <th className="pb-2 font-medium">Name</th>
              <th className="pb-2 font-medium">Connection</th>
              <th className="pb-2 font-medium">Provider</th>
              <th className="pb-2 font-medium">Schedule</th>
              <th className="pb-2 font-medium">Created</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr
                key={job.id}
                className="border-b border-gray-100 hover:bg-gray-50"
              >
                <td className="py-3">
                  <Link
                    to="/jobs/$id"
                    params={{ id: job.id }}
                    className="font-medium text-blue-600 hover:underline"
                  >
                    {job.name}
                  </Link>
                </td>
                <td className="py-3">
                  {connectionMap.get(job.connectionId) ?? (
                    <span className="text-gray-400">Unknown</span>
                  )}
                </td>
                <td className="py-3">
                  {providerMap.get(job.providerId) ?? (
                    <span className="text-gray-400">Unknown</span>
                  )}
                </td>
                <td className="py-3 font-mono text-xs">
                  {job.schedule ?? (
                    <span className="text-gray-400">Manual</span>
                  )}
                </td>
                <td className="py-3 text-gray-500">
                  {new Date(job.createdAt).toLocaleDateString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
