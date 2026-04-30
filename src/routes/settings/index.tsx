import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { listConnections } from '#/functions/connections.functions'
import { listProviders } from '#/functions/providers.functions'
import { PageHeader } from '#/components/layout/page-header'
import { Button } from '#/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'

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
      <PageHeader
        title="Settings"
        subtitle="Manage your data connections and email providers."
      />

      {/* Connections */}
      <div className="mt-8">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-foreground">
            Data Connections
          </h3>
          <Button size="sm" render={<Link to="/settings/connections/new" />}>
            New Data Connection
          </Button>
        </div>

        {connections.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">
            No data connections yet. Add your first data connection to get
            started.
          </p>
        ) : (
          <div className="mt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {connections.map((conn) => (
                  <TableRow
                    key={conn.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() =>
                      navigate({
                        to: '/settings/connections/$id',
                        params: { id: conn.id },
                      })
                    }
                  >
                    <TableCell className="font-medium text-primary">
                      {conn.name}
                    </TableCell>
                    <TableCell className="capitalize">{conn.type}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {new Date(conn.createdAt).toLocaleDateString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {/* Providers */}
      <div className="mt-10">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-foreground">
            Email Providers
          </h3>
          <Button size="sm" render={<Link to="/settings/providers/new" />}>
            New Email Provider
          </Button>
        </div>

        {providers.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">
            No email providers yet. Add your first email provider to get
            started.
          </p>
        ) : (
          <div className="mt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {providers.map((prov) => (
                  <TableRow
                    key={prov.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() =>
                      navigate({
                        to: '/settings/providers/$id',
                        params: { id: prov.id },
                      })
                    }
                  >
                    <TableCell className="font-medium text-primary">
                      {prov.name}
                    </TableCell>
                    <TableCell className="capitalize">{prov.type}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {new Date(prov.createdAt).toLocaleDateString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  )
}
