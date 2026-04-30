import { Link, useRouterState } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Plus, Settings, Zap } from 'lucide-react'
import { Separator } from '#/components/ui/separator'
import { listJobs } from '#/functions/jobs.functions'

/** Max jobs to show in the sidebar before showing "View all". */
const SIDEBAR_JOB_LIMIT = 10

export function Sidebar() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  const { data: jobs = [] } = useQuery({
    queryKey: ['jobs'],
    queryFn: () => listJobs(),
  })

  const visibleJobs = jobs.slice(0, SIDEBAR_JOB_LIMIT)
  const hasMore = jobs.length > SIDEBAR_JOB_LIMIT

  return (
    <aside className="shrink-0 border-b border-border bg-sidebar px-4 py-6 md:w-56 md:border-b-0 md:border-r md:py-8">
      <nav className="text-sm">
        {/* Pipelines section */}
        <div>
          <Link
            to="/"
            className="flex items-center gap-2 rounded-md px-2 py-1.5 font-medium text-sidebar-foreground hover:bg-sidebar-accent"
            activeProps={{
              className:
                'flex items-center gap-2 rounded-md px-2 py-1.5 font-medium text-sidebar-foreground bg-sidebar-accent',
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
                  className={`truncate rounded-md px-2 py-1 text-xs ${
                    isActive
                      ? 'bg-sidebar-accent font-medium text-sidebar-foreground'
                      : 'text-muted-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-foreground'
                  }`}
                >
                  {job.name}
                </Link>
              )
            })}

            {hasMore && (
              <Link
                to="/"
                className="px-2 py-1 text-xs text-muted-foreground hover:text-sidebar-foreground"
              >
                View all &rarr;
              </Link>
            )}

            <Link
              to="/jobs/new"
              className="mt-0.5 flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
            >
              <Plus className="h-3 w-3" />
              New Pipeline
            </Link>
          </div>
        </div>

        <Separator className="my-4" />

        {/* Settings link */}
        <div>
          <Link
            to="/settings"
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sidebar-foreground hover:bg-sidebar-accent"
            activeProps={{
              className:
                'flex items-center gap-2 rounded-md px-2 py-1.5 font-medium text-sidebar-foreground bg-sidebar-accent',
            }}
          >
            <Settings className="h-4 w-4" />
            Settings
          </Link>
        </div>
      </nav>
    </aside>
  )
}
