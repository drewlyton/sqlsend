import { useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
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
import {
  Loader2,
  ChevronLeft,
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
      <div className="text-center text-gray-500">
        <h2 className="text-2xl font-bold">Run not found</h2>
      </div>
    )
  }

  const isActive = run.status === 'pending' || run.status === 'running'
  const totalResults = resultsData?.total ?? 0
  const totalPages = Math.ceil(totalResults / RESULTS_PAGE_SIZE)

  return (
    <div>
      {/* Breadcrumb */}
      <Link
        to="/jobs/$id"
        params={{ id: jobId }}
        className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        <ChevronLeft className="h-4 w-4" />
        Back to {run.jobName}
      </Link>

      {/* Header */}
      <div className="flex items-center gap-3">
        <h2 className="text-2xl font-bold">Run</h2>
        <RunStatusBadge status={run.status} sendFailed={run.sendFailed} />

        {isActive && (
          <button
            type="button"
            onClick={() => cancelMutation.mutate()}
            disabled={cancelMutation.isPending}
            className="ml-auto flex items-center gap-2 rounded border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            {cancelMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <XCircle className="h-4 w-4" />
            )}
            Cancel Run
          </button>
        )}
      </div>

      {/* Meta */}
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="font-medium text-gray-500">Trigger</dt>
          <dd className="mt-0.5 capitalize">{run.trigger}</dd>
        </div>
        <div>
          <dt className="font-medium text-gray-500">Started</dt>
          <dd className="mt-0.5">
            {run.startedAt
              ? new Date(run.startedAt).toLocaleString()
              : 'Not yet'}
          </dd>
        </div>
        <div>
          <dt className="font-medium text-gray-500">Completed</dt>
          <dd className="mt-0.5">
            {run.completedAt
              ? new Date(run.completedAt).toLocaleString()
              : run.status === 'running'
                ? 'In progress...'
                : 'N/A'}
          </dd>
        </div>
        <div>
          <dt className="font-medium text-gray-500">Rows</dt>
          <dd className="mt-0.5">
            {run.rowCount != null ? run.rowCount.toLocaleString() : 'N/A'}
          </dd>
        </div>
        {run.maxRetries > 0 && (
          <div>
            <dt className="font-medium text-gray-500">Attempt</dt>
            <dd className="mt-0.5">
              {run.attempts + 1} of {run.maxRetries + 1}
            </dd>
          </div>
        )}
      </dl>

      {/* Retry info banner */}
      {run.status === 'pending' && run.attempts > 0 && run.nextRetryAt && (
        <div className="mt-4 rounded border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700">
          Retry attempt {run.attempts + 1} — scheduled for{' '}
          {new Date(run.nextRetryAt).toLocaleString()}
        </div>
      )}

      {/* Summary stats */}
      <div className="mt-6">
        <h3 className="text-lg font-semibold">Send Summary</h3>
        <SendSummary run={run} />
      </div>

      {/* Error message */}
      {run.error && (
        <div className="mt-4 rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <strong>Error:</strong> {run.error}
        </div>
      )}

      {/* Cancellation message */}
      {run.status === 'cancelled' && (
        <div className="mt-4 rounded border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm text-yellow-700">
          Run was cancelled.{' '}
          {run.sendAttempted > 0 &&
            `${run.sendSucceeded} of ${run.sendAttempted} sent before cancellation.`}
        </div>
      )}

      {/* Per-row results table */}
      {resultsData && (resultsData.results.length > 0 || statusFilter) && (
        <div className="mt-8">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold">
              Row Results{' '}
              <span className="text-sm font-normal text-gray-500">
                ({totalResults} total)
              </span>
            </h3>
            <DownloadLogButton runId={runId} />
          </div>

          {/* Status filter tabs */}
          <div className="mt-3 flex gap-1 rounded-lg border border-gray-200 bg-gray-50 p-1">
            {(
              [
                { value: undefined, label: 'All', count: run.sendAttempted },
                { value: 'sent' as const, label: 'Sent', count: run.sendSucceeded },
                { value: 'failed' as const, label: 'Failed', count: run.sendFailed },
                {
                  value: 'skipped' as const,
                  label: 'Skipped',
                  count: run.sendAttempted - run.sendSucceeded - run.sendFailed,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.label}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.value)
                  setResultsPage(0)
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  statusFilter === tab.value
                    ? 'bg-white text-gray-900 shadow-sm'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {tab.label}
                {tab.count > 0 && (
                  <span className="ml-1.5 text-gray-400">{tab.count}</span>
                )}
              </button>
            ))}
          </div>

          {resultsData.results.length > 0 ? (
            <ResultsTable results={resultsData.results} />
          ) : (
            <p className="mt-4 text-sm text-gray-500">
              No {statusFilter} results.
            </p>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between text-sm">
              <span className="text-gray-500">
                Page {resultsPage + 1} of {totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setResultsPage((p) => Math.max(0, p - 1))}
                  disabled={resultsPage === 0}
                  className="rounded border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setResultsPage((p) => Math.min(totalPages - 1, p + 1))
                  }
                  disabled={resultsPage >= totalPages - 1}
                  className="rounded border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Pending state */}
      {run.status === 'pending' && (
        <div className="mt-8 flex items-center gap-3 rounded border border-gray-200 bg-gray-50 px-4 py-6 text-sm text-gray-500">
          <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
          Waiting for worker to pick up this run...
        </div>
      )}

      {/* Running with no results yet */}
      {run.status === 'running' && (!resultsData || resultsData.results.length === 0) && (
        <div className="mt-8 flex items-center gap-3 rounded border border-blue-200 bg-blue-50 px-4 py-6 text-sm text-blue-700">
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
      <p className="mt-2 text-sm text-gray-500">
        Waiting for execution to start...
      </p>
    )
  }

  return (
    <div className="mt-2 flex gap-6 text-sm">
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full bg-green-500" />
        <span>
          <strong>{run.sendSucceeded}</strong> sent
        </span>
      </div>
      {skipped > 0 && (
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-gray-400" />
          <span>
            <strong>{skipped}</strong> skipped
          </span>
        </div>
      )}
      {run.sendFailed > 0 && (
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
          <span>
            <strong>{run.sendFailed}</strong> failed
          </span>
        </div>
      )}
      {run.status === 'running' && (
        <span className="text-gray-400">
          ({run.sendAttempted} / {run.rowCount ?? '?'} processed)
        </span>
      )}
    </div>
  )
}

function ResultsTable({ results }: { results: RowResult[] }) {
  const [expandedRow, setExpandedRow] = useState<number | null>(null)

  return (
    <div className="mt-2 overflow-x-auto rounded border border-gray-200">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-gray-200 bg-gray-50">
            <th className="w-8 px-3 py-2" />
            <th className="px-3 py-2 font-medium text-gray-700">Row</th>
            <th className="px-3 py-2 font-medium text-gray-700">Recipient</th>
            <th className="px-3 py-2 font-medium text-gray-700">Status</th>
            <th className="px-3 py-2 font-medium text-gray-700">
              Message ID
            </th>
          </tr>
        </thead>
        <tbody>
          {results.map((result) => (
            <>
              <tr
                key={result.rowIndex}
                className={`border-b border-gray-100 ${result.error ? 'cursor-pointer hover:bg-gray-50' : ''}`}
                onClick={() =>
                  result.error &&
                  setExpandedRow(
                    expandedRow === result.rowIndex ? null : result.rowIndex,
                  )
                }
              >
                <td className="px-3 py-2 text-gray-400">
                  {result.error ? (
                    expandedRow === result.rowIndex ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )
                  ) : null}
                </td>
                <td className="px-3 py-2 font-mono text-xs text-gray-500">
                  {result.rowIndex}
                </td>
                <td className="px-3 py-2 font-mono text-xs">
                  {result.recipientId}
                </td>
                <td className="px-3 py-2">
                  <RowStatusBadge status={result.status} />
                </td>
                <td className="px-3 py-2 font-mono text-xs text-gray-500">
                  {result.providerMessageId ?? '—'}
                </td>
              </tr>
              {expandedRow === result.rowIndex && result.error && (
                <tr key={`${result.rowIndex}-error`}>
                  <td colSpan={5} className="bg-gray-50 px-6 py-3">
                    <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                      {result.error}
                    </div>
                  </td>
                </tr>
              )}
            </>
          ))}
        </tbody>
      </table>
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
    <button
      type="button"
      onClick={handleDownload}
      disabled={isDownloading}
      className="flex items-center gap-2 rounded border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
    >
      {isDownloading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Download className="h-4 w-4" />
      )}
      Download log
    </button>
  )
}

function RowStatusBadge({ status }: { status: RowResult['status'] }) {
  const config = {
    sent: { label: 'Sent', className: 'bg-green-100 text-green-700' },
    failed: { label: 'Failed', className: 'bg-red-100 text-red-700' },
    skipped: { label: 'Skipped', className: 'bg-gray-100 text-gray-600' },
  }

  const c = config[status]

  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${c.className}`}
    >
      {c.label}
    </span>
  )
}
