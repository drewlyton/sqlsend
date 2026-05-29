import { useState, useRef, useEffect } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  getRunFn,
  cancelRunFn,
  getRunResultsFn,
  downloadRunLogFn,
  downloadAudienceCsvFn,
  hasAudienceFileFn,
  getRunEventsFn,
} from '#/functions/runs.functions'
import type { SerializableRunDetails } from '#/functions/runs.functions'
import type { RowResult, RowStatusFilter, RunEvent } from '#/db/queries/files'
import { RunStatusBadge } from '#/components/run-status-badge'
import { BackLink } from '#/components/layout/back-link'
import { DetailGrid } from '#/components/layout/detail-grid'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from '#/components/ui/table'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '#/components/ui/tabs'
import {
  Loader2,
  XCircle,
  ChevronDown,
  ChevronRight,
  Download,
  Users,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Info,
  ScrollText,
  LayoutList,
} from 'lucide-react'

export const Route = createFileRoute('/jobs/$id_/runs/$runId')({
  loader: async ({ context, params }) => {
    await context.queryClient.ensureQueryData({
      queryKey: ['jobs', params.id, 'runs', params.runId],
      queryFn: () => getRunFn({ data: { runId: params.runId } }),
    })
  },
  component: RunDetail,
})

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const RESULTS_PAGE_SIZE = 50

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

function RunDetail() {
  const { id: jobId, runId } = Route.useParams()
  const queryClient = useQueryClient()

  const { data: run } = useQuery({
    queryKey: ['jobs', jobId, 'runs', runId],
    queryFn: () => getRunFn({ data: { runId } }),
    // Poll every 2s while the run is in progress
    refetchInterval: (query) => {
      const status = query.state.data?.status
      if (status === 'pending' || status === 'running') return 2000
      return false
    },
  })

  const [resultsPage, setResultsPage] = useState(0)
  const [statusFilter, setStatusFilter] = useState<RowStatusFilter | undefined>(
    undefined,
  )
  const [activeTab, setActiveTab] = useState('overview')

  const { data: resultsData } = useQuery({
    queryKey: [
      'jobs',
      jobId,
      'runs',
      runId,
      'results',
      resultsPage,
      statusFilter ?? 'all',
    ],
    queryFn: () =>
      getRunResultsFn({
        data: {
          runId,
          offset: resultsPage * RESULTS_PAGE_SIZE,
          limit: RESULTS_PAGE_SIZE,
          statusFilter,
        },
      }),
    // Only fetch results when the run is not pending
    enabled: !!run && run.status !== 'pending',
    // Also poll results while running
    refetchInterval: () => {
      if (run?.status === 'running') return 3000
      return false
    },
  })

  const { data: audienceData } = useQuery({
    queryKey: ['jobs', jobId, 'runs', runId, 'audience'],
    queryFn: () => hasAudienceFileFn({ data: { runId } }),
    // Only check once the run has started (query has executed)
    enabled: !!run && run.status !== 'pending',
  })

  const cancelMutation = useMutation({
    mutationFn: () => cancelRunFn({ data: { runId } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['jobs', jobId, 'runs', runId],
      })
    },
  })

  if (!run) {
    return (
      <div className="text-center text-muted-foreground">
        <h2 className="text-2xl font-bold">Run not found</h2>
      </div>
    )
  }

  const isActive = run.status === 'pending' || run.status === 'running'
  const totalResults = resultsData?.total ?? 0
  const totalPages = Math.ceil(totalResults / RESULTS_PAGE_SIZE)

  const resultFilterValue = statusFilter ?? 'all'

  return (
    <div>
      {/* Breadcrumb */}
      <BackLink
        to="/jobs/$id"
        params={{ id: jobId }}
        label={`Back to ${run.jobName}`}
      />

      {/* Header */}
      <div className="flex items-center gap-3">
        <h2 className="text-2xl font-bold text-foreground">Run</h2>
        <RunStatusBadge status={run.status} sendFailed={run.sendFailed} />

        {isActive && (
          <Button
            variant="destructive"
            size="sm"
            className="ml-auto"
            onClick={() => cancelMutation.mutate()}
            disabled={cancelMutation.isPending}
          >
            {cancelMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <XCircle className="h-4 w-4" />
            )}
            Cancel Run
          </Button>
        )}
      </div>

      {/* Meta */}
      <div className="mt-4">
        <DetailGrid
          columns={4}
          items={[
            { label: 'Trigger', value: <span className="capitalize">{run.trigger}</span> },
            {
              label: 'Started',
              value: run.startedAt
                ? new Date(run.startedAt).toLocaleString()
                : 'Not yet',
            },
            {
              label: 'Completed',
              value: run.completedAt
                ? new Date(run.completedAt).toLocaleString()
                : run.status === 'running'
                  ? 'In progress...'
                  : 'N/A',
            },
            {
              label: 'Rows',
              value: run.rowCount != null ? run.rowCount.toLocaleString() : 'N/A',
            },
            ...(run.maxRetries > 0
              ? [
                  {
                    label: 'Attempt',
                    value: `${run.attempts + 1} of ${run.maxRetries + 1}`,
                  },
                ]
              : []),
          ]}
        />
      </div>

      {/* Progress bar — visible while running */}
      <ProgressBar run={run} />

      {/* Retry info banner */}
      {run.status === 'pending' && run.attempts > 0 && run.nextRetryAt && (
        <div className="mt-4 rounded border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-primary">
          Retry attempt {run.attempts + 1} — scheduled for{' '}
          {new Date(run.nextRetryAt).toLocaleString()}
        </div>
      )}

      {/* Top-level tabs: Overview + Live Log */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="mt-6">
        <TabsList variant="line">
          <TabsTrigger value="overview">
            <LayoutList className="h-4 w-4" />
            Overview
          </TabsTrigger>
          <TabsTrigger value="log">
            <ScrollText className="h-4 w-4" />
            Live Log
            {isActive && (
              <span className="ml-1.5 h-2 w-2 rounded-full bg-primary animate-pulse" />
            )}
          </TabsTrigger>
        </TabsList>

        {/* ===================== Overview Tab ===================== */}
        <TabsContent value="overview">
          {/* Summary stats */}
          <div className="mt-6">
            <h3 className="text-lg font-semibold text-foreground">Send Summary</h3>
            <SendSummary run={run} />
          </div>

          {/* Error message */}
          {run.error && (
            <div className="mt-4 rounded border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              <strong>Error:</strong> {run.error}
            </div>
          )}

          {/* Cancellation message */}
          {run.status === 'cancelled' && (
            <div className="mt-4 rounded border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
              Run was cancelled.{' '}
              {run.sendAttempted > 0 &&
                `${run.sendSucceeded} of ${run.sendAttempted} sent before cancellation.`}
            </div>
          )}

          {/* Per-row results table */}
          {resultsData && (resultsData.results.length > 0 || statusFilter) && (
            <div className="mt-8">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-foreground">
                  Row Results{' '}
                  <span className="text-sm font-normal text-muted-foreground">
                    ({totalResults} total)
                  </span>
                </h3>
                <div className="flex gap-2">
                  {audienceData?.available && (
                    <DownloadAudienceButton runId={runId} />
                  )}
                  <DownloadLogButton runId={runId} />
                </div>
              </div>

              {/* Status filter tabs */}
              <Tabs
                value={resultFilterValue}
                onValueChange={(value) => {
                  setStatusFilter(value === 'all' ? undefined : (value as RowStatusFilter))
                  setResultsPage(0)
                }}
                className="mt-3"
              >
                <TabsList>
                  <TabsTrigger value="all">
                    All
                    {run.sendAttempted > 0 && (
                      <span className="ml-1.5 text-muted-foreground">{run.sendAttempted}</span>
                    )}
                  </TabsTrigger>
                  <TabsTrigger value="sent">
                    Sent
                    {run.sendSucceeded > 0 && (
                      <span className="ml-1.5 text-muted-foreground">{run.sendSucceeded}</span>
                    )}
                  </TabsTrigger>
                  <TabsTrigger value="failed">
                    Failed
                    {run.sendFailed > 0 && (
                      <span className="ml-1.5 text-muted-foreground">{run.sendFailed}</span>
                    )}
                  </TabsTrigger>
                  <TabsTrigger value="skipped">
                    Skipped
                    {run.sendAttempted - run.sendSucceeded - run.sendFailed > 0 && (
                      <span className="ml-1.5 text-muted-foreground">
                        {run.sendAttempted - run.sendSucceeded - run.sendFailed}
                      </span>
                    )}
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              {resultsData.results.length > 0 ? (
                <ResultsTable results={resultsData.results} />
              ) : (
                <p className="mt-4 text-sm text-muted-foreground">
                  No {statusFilter} results.
                </p>
              )}

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="mt-4 flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">
                    Page {resultsPage + 1} of {totalPages}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setResultsPage((p) => Math.max(0, p - 1))}
                      disabled={resultsPage === 0}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setResultsPage((p) => Math.min(totalPages - 1, p + 1))
                      }
                      disabled={resultsPage >= totalPages - 1}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Pending state */}
          {run.status === 'pending' && (
            <div className="mt-8 flex items-center gap-3 rounded border border-border bg-muted px-4 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              Waiting for worker to pick up this run...
            </div>
          )}

          {/* Running with no results yet */}
          {run.status === 'running' && (!resultsData || resultsData.results.length === 0) && (
            <div className="mt-8 flex items-center gap-3 rounded border border-primary/30 bg-primary/10 px-4 py-6 text-sm text-primary">
              <Loader2 className="h-5 w-5 animate-spin" />
              Executing query and sending...
            </div>
          )}
        </TabsContent>

        {/* ===================== Live Log Tab ===================== */}
        <TabsContent value="log">
          <LiveLog runId={runId} isActive={isActive} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Progress Bar
// ---------------------------------------------------------------------------

function ProgressBar({ run }: { run: SerializableRunDetails }) {
  if (run.status !== 'running' && run.status !== 'pending') return null

  if (run.status === 'pending') {
    return (
      <div className="mt-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Waiting for worker...
        </div>
      </div>
    )
  }

  // Running state
  const rowCount = run.rowCount ?? 0
  const attempted = run.sendAttempted
  const pct = rowCount > 0 ? Math.round((attempted / rowCount) * 100) : 0

  const phaseText =
    rowCount === 0
      ? 'Executing query...'
      : `Sending... ${attempted.toLocaleString()} of ${rowCount.toLocaleString()} rows (${pct}%)`

  return (
    <div className="mt-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1.5">
        <Loader2 className="h-4 w-4 animate-spin" />
        {phaseText}
      </div>
      {rowCount > 0 && (
        <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
          <div
            className="h-full rounded-full bg-primary transition-all duration-500 ease-out"
            style={{ width: `${Math.min(100, pct)}%` }}
          />
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Live Log
// ---------------------------------------------------------------------------

function LiveLog({ runId, isActive }: { runId: string; isActive: boolean }) {
  const [allEvents, setAllEvents] = useState<RunEvent[]>([])
  const [cursor, setCursor] = useState(0)
  const logEndRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [autoScroll, setAutoScroll] = useState(true)

  const { data } = useQuery({
    queryKey: ['runs', runId, 'events', cursor],
    queryFn: () => getRunEventsFn({ data: { runId, afterLine: cursor } }),
    refetchInterval: isActive ? 2000 : false,
  })

  // Append new events when data arrives
  useEffect(() => {
    if (data && data.events.length > 0) {
      setAllEvents((prev) => [...prev, ...data.events])
      setCursor(data.nextCursor)
    }
  }, [data])

  // Auto-scroll to bottom when new events arrive
  useEffect(() => {
    if (autoScroll && logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [allEvents, autoScroll])

  // Detect if user has scrolled up (disable auto-scroll)
  function handleScroll() {
    if (!containerRef.current) return
    const { scrollTop, scrollHeight, clientHeight } = containerRef.current
    const atBottom = scrollHeight - scrollTop - clientHeight < 40
    setAutoScroll(atBottom)
  }

  if (allEvents.length === 0 && !isActive) {
    return (
      <div className="mt-6 flex items-center justify-center rounded border border-border bg-muted px-4 py-12 text-sm text-muted-foreground">
        No log events available for this run.
      </div>
    )
  }

  if (allEvents.length === 0 && isActive) {
    return (
      <div className="mt-6 flex items-center justify-center gap-3 rounded border border-border bg-muted px-4 py-12 text-sm text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
        Waiting for events...
      </div>
    )
  }

  return (
    <div className="mt-6">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="max-h-[500px] overflow-y-auto rounded border border-border bg-muted/50 font-mono text-xs"
      >
        <div className="divide-y divide-border/50">
          {allEvents.map((event, i) => (
            <LogEventRow key={i} event={event} />
          ))}
        </div>
        <div ref={logEndRef} />
      </div>

      {isActive && !autoScroll && (
        <div className="mt-2 flex justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setAutoScroll(true)
              logEndRef.current?.scrollIntoView({ behavior: 'smooth' })
            }}
          >
            <ChevronDown className="h-3 w-3" />
            Scroll to latest
          </Button>
        </div>
      )}
    </div>
  )
}

function LogEventRow({ event }: { event: RunEvent }) {
  const time = new Date(event.timestamp)
  const timeStr = time.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

  const iconMap = {
    info: <Info className="h-3.5 w-3.5 text-muted-foreground" />,
    success: <CheckCircle2 className="h-3.5 w-3.5 text-success" />,
    error: <AlertCircle className="h-3.5 w-3.5 text-destructive" />,
    warn: <AlertTriangle className="h-3.5 w-3.5 text-warning" />,
  }

  const phaseColors: Record<string, string> = {
    system: 'text-muted-foreground',
    query: 'text-blue-400',
    validate: 'text-purple-400',
    send: 'text-foreground',
    finalize: 'text-foreground',
  }

  return (
    <div className="flex items-start gap-3 px-3 py-2 hover:bg-muted/80">
      <span className="shrink-0 text-muted-foreground tabular-nums">{timeStr}</span>
      <span className="shrink-0 mt-0.5">{iconMap[event.level]}</span>
      <span className={`shrink-0 w-14 uppercase text-[10px] font-medium mt-0.5 ${phaseColors[event.phase] ?? 'text-muted-foreground'}`}>
        {event.phase}
      </span>
      <span className={event.level === 'error' ? 'text-destructive' : 'text-foreground'}>
        {event.message}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function SendSummary({ run }: { run: SerializableRunDetails }) {
  const skipped = run.sendAttempted - run.sendSucceeded - run.sendFailed

  if (run.status === 'pending') {
    return (
      <p className="mt-2 text-sm text-muted-foreground">
        Waiting for execution to start...
      </p>
    )
  }

  return (
    <div className="mt-2 flex gap-6 text-sm">
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full bg-success" />
        <span>
          <strong>{run.sendSucceeded}</strong> sent
        </span>
      </div>
      {skipped > 0 && (
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-muted-foreground" />
          <span>
            <strong>{skipped}</strong> skipped
          </span>
        </div>
      )}
      {run.sendFailed > 0 && (
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-destructive" />
          <span>
            <strong>{run.sendFailed}</strong> failed
          </span>
        </div>
      )}
      {run.status === 'running' && (
        <span className="text-muted-foreground">
          ({run.sendAttempted} / {run.rowCount ?? '?'} processed)
        </span>
      )}
    </div>
  )
}

function ResultsTable({ results }: { results: RowResult[] }) {
  const [expandedRow, setExpandedRow] = useState<number | null>(null)

  return (
    <div className="mt-2 rounded border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8" />
            <TableHead>Row</TableHead>
            <TableHead>Recipient</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Message ID</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {results.map((result) => (
            <>
              <TableRow
                key={result.rowIndex}
                className={result.error ? 'cursor-pointer hover:bg-muted/50' : ''}
                onClick={() =>
                  result.error &&
                  setExpandedRow(
                    expandedRow === result.rowIndex ? null : result.rowIndex,
                  )
                }
              >
                <TableCell className="text-muted-foreground">
                  {result.error ? (
                    expandedRow === result.rowIndex ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )
                  ) : null}
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {result.rowIndex}
                </TableCell>
                <TableCell className="font-mono text-xs">
                  {result.recipientId}
                </TableCell>
                <TableCell>
                  <RowStatusBadge status={result.status} />
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {result.providerMessageId ?? '—'}
                </TableCell>
              </TableRow>
              {expandedRow === result.rowIndex && result.error && (
                <TableRow key={`${result.rowIndex}-error`}>
                  <TableCell colSpan={5} className="bg-muted px-6 py-3">
                    <div className="rounded border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                      {result.error}
                    </div>
                  </TableCell>
                </TableRow>
              )}
            </>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function DownloadAudienceButton({ runId }: { runId: string }) {
  const [isDownloading, setIsDownloading] = useState(false)

  async function handleDownload() {
    setIsDownloading(true)
    try {
      const { data, fileName } = await downloadAudienceCsvFn({
        data: { runId },
      })

      const binary = atob(data)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i)
      }

      const blob = new Blob([bytes], { type: 'text/csv' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error('Failed to download audience CSV:', err)
    } finally {
      setIsDownloading(false)
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleDownload}
      disabled={isDownloading}
    >
      {isDownloading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Users className="h-4 w-4" />
      )}
      Download audience
    </Button>
  )
}

function DownloadLogButton({ runId }: { runId: string }) {
  const [isDownloading, setIsDownloading] = useState(false)

  async function handleDownload() {
    setIsDownloading(true)
    try {
      const { data, fileName } = await downloadRunLogFn({ data: { runId } })

      const binary = atob(data)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i)
      }

      const blob = new Blob([bytes], { type: 'application/zip' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error('Failed to download log:', err)
    } finally {
      setIsDownloading(false)
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleDownload}
      disabled={isDownloading}
    >
      {isDownloading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Download className="h-4 w-4" />
      )}
      Download log
    </Button>
  )
}

function RowStatusBadge({ status }: { status: RowResult['status'] }) {
  const config = {
    sent: { label: 'Sent', variant: 'outline' as const, className: 'border-success/30 text-success' },
    failed: { label: 'Failed', variant: 'destructive' as const },
    skipped: { label: 'Skipped', variant: 'secondary' as const },
  }

  const c = config[status]

  return (
    <Badge variant={c.variant} className={c.className}>
      {c.label}
    </Badge>
  )
}
