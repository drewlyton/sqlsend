import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  getRunFn,
  cancelRunFn,
  getRunResultsFn,
  downloadRunLogFn,
} from '#/functions/runs.functions'
import type { SerializableRunDetails } from '#/functions/runs.functions'
import type { RowResult, RowStatusFilter } from '#/db/queries/files'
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

  const tabValue = statusFilter ?? 'all'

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

      {/* Retry info banner */}
      {run.status === 'pending' && run.attempts > 0 && run.nextRetryAt && (
        <div className="mt-4 rounded border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-primary">
          Retry attempt {run.attempts + 1} — scheduled for{' '}
          {new Date(run.nextRetryAt).toLocaleString()}
        </div>
      )}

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
            <DownloadLogButton runId={runId} />
          </div>

          {/* Status filter tabs */}
          <Tabs
            value={tabValue}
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

function DownloadLogButton({ runId }: { runId: string }) {
  const [isDownloading, setIsDownloading] = useState(false)

  async function handleDownload() {
    setIsDownloading(true)
    try {
      const { data, fileName } = await downloadRunLogFn({ data: { runId } })

      // Decode base64 to binary
      const binary = atob(data)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i)
      }

      // Trigger browser download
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
