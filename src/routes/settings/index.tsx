import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { listConnections } from '#/functions/connections.functions'
import { listProviders } from '#/functions/providers.functions'
import { PageHeader } from '#/components/layout/page-header'
import { Button } from '#/components/ui/button'
import { Database, Send, Plus } from 'lucide-react'
import { ServiceBadge } from '#/components/service-icon'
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
        subtitle="Manage your data sources and email senders."
      />

      {/* Connections */}
      <div className="mt-8">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg font-semibold text-foreground">
            <Database className="h-4 w-4 text-muted-foreground" />
            Data Sources
          </h3>
          <Button nativeButton={false} size="sm" render={<Link to="/settings/connections/new" />}>
            <Plus data-icon="inline-start" />
            New Data Source
          </Button>
        </div>

        {connections.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">
            No data sources yet. Add your first data source to get
            started.
          </p>
        ) : (
          <div className="mt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-1/2">Name</TableHead>
                  <TableHead className="w-1/4">Type</TableHead>
                  <TableHead className="w-1/4">Created</TableHead>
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
                    <TableCell><ServiceBadge type={conn.type} size={14} /></TableCell>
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
          <h3 className="flex items-center gap-2 text-lg font-semibold text-foreground">
            <Send className="h-4 w-4 text-muted-foreground" />
            Email Senders
          </h3>
          <Button nativeButton={false} size="sm" render={<Link to="/settings/providers/new" />}>
            <Plus data-icon="inline-start" />
            New Email Sender
          </Button>
        </div>

        {providers.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">
            No email senders yet. Add your first email sender to get
            started.
          </p>
        ) : (
          <div className="mt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-1/2">Name</TableHead>
                  <TableHead className="w-1/4">Type</TableHead>
                  <TableHead className="w-1/4">Created</TableHead>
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
                    <TableCell><ServiceBadge type={prov.type} size={14} /></TableCell>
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
