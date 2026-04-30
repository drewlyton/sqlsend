import { Link, useRouterState } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Plus, Settings, Zap } from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
  SidebarSeparator,
} from '#/components/ui/sidebar'
import { listJobs } from '#/functions/jobs.functions'

/** Max jobs to show in the sidebar before showing "View all". */
const SIDEBAR_JOB_LIMIT = 10

export function AppSidebar() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  const { data: jobs = [] } = useQuery({
    queryKey: ['jobs'],
    queryFn: () => listJobs(),
  })

  const visibleJobs = jobs.slice(0, SIDEBAR_JOB_LIMIT)
  const hasMore = jobs.length > SIDEBAR_JOB_LIMIT

  return (
    <Sidebar collapsible="none">
      <SidebarContent>
        {/* Pipelines */}
        <SidebarGroup>
          <SidebarGroupLabel>Pipelines</SidebarGroupLabel>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                render={<Link to="/" />}
                isActive={pathname === '/'}
              >
                <Zap />
                <span>All Pipelines</span>
              </SidebarMenuButton>

              {visibleJobs.length > 0 && (
                <SidebarMenuSub>
                  {visibleJobs.map((job) => {
                    const isActive =
                      pathname === `/jobs/${job.id}` ||
                      pathname.startsWith(`/jobs/${job.id}/`)

                    return (
                      <SidebarMenuSubItem key={job.id}>
                        <SidebarMenuSubButton
                          render={
                            <Link to="/jobs/$id" params={{ id: job.id }} />
                          }
                          isActive={isActive}
                        >
                          <span>{job.name}</span>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    )
                  })}

                  {hasMore && (
                    <SidebarMenuSubItem>
                      <SidebarMenuSubButton
                        render={<Link to="/" />}
                        size="sm"
                      >
                        <span className="text-muted-foreground">
                          View all &rarr;
                        </span>
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  )}
                </SidebarMenuSub>
              )}
            </SidebarMenuItem>

            <SidebarMenuItem>
              <SidebarMenuButton
                render={<Link to="/jobs/new" />}
                isActive={pathname === '/jobs/new'}
              >
                <Plus />
                <span>New Pipeline</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>

        <SidebarSeparator />

        {/* Settings */}
        <SidebarGroup>
          <SidebarGroupLabel>Settings</SidebarGroupLabel>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                render={<Link to="/settings" />}
                isActive={pathname.startsWith('/settings')}
              >
                <Settings />
                <span>Settings</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  )
}
