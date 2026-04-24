# Slice 3: One-Off Send

## Goal

A user can manually trigger a job, emails are actually sent via the provider, and the user can view the run results with per-row send statuses.

## Components involved

| Component | Interface subset used |
|-----------|----------------------|
| [App Shell](../components/app-shell.md) | `/jobs/:id`, `/jobs/:id/runs/:runId`, `triggerJob`, `getRun`, `cancelRun` |
| [Database](../components/database.md) | `insertRun`, `claimPendingRun`, `updateRunStatus`, `appendRowResults`, `finalizeRunResults`, `getRunDetails`, `readRunResults`, `setCachedQueryResult` |
| [Warehouse Connectors](../components/warehouse-connectors.md) | `createConnector`, `executeQuery` |
| [Send Providers](../components/send-providers.md) | `createProvider`, `send`, `sendBatch` |
| [Job Engine](../components/job-engine.md) | `startEngine`, `triggerRun`, `cancelRun` (worker loop + runner) |

## Flow

1. User navigates to `/jobs/:id` for an existing job
2. User clicks "Run Now"
3. App Shell calls `triggerJob` server function → Job Engine's `triggerRun(jobId)` → inserts a `Run` with `status: 'pending'`, `trigger: 'manual'` → returns the run
4. UI redirects to `/jobs/:id/runs/:runId` — shows run status as "Pending"
5. UI starts polling via TanStack Query (`refetchInterval: 2000` while status is `pending` or `running`)

**Meanwhile, in the Job Engine worker loop:**

6. Worker polls DB → `claimPendingRun(3)` picks up the pending run → sets status to `running`
7. Runner loads job config (connection, provider, SQL, template, column mapping)
8. Runner creates warehouse connector → calls `executeQuery(sql, { maxRows: job.maxRows })`
9. Runner caches query result to NDJSON temp file via `setCachedQueryResult`
10. Runner creates send provider
11. Runner validates query columns against required variables (same as dry-run — if validation fails, mark run as `failed` with error)
12. Runner iterates rows:
    - For each row (or batch of rows):
      a. Map query columns to template variables using `job.columnMapping`
      b. Extract recipient: `email` from mapped column, `id` if present, `name` if present
      c. If a required variable is `null` → skip row, record as `skipped` with error message
      d. Call `provider.send(params)` or `provider.sendBatch(paramsBatch)`
      e. Append result to NDJSON temp file via `appendRowResults`
    - Between batches: check if run has been cancelled → if so, stop sending
    - Between batches: check elapsed time against `job.timeoutSeconds` → if exceeded, cancel
13. Runner calls `finalizeRunResults(runId)` → closes temp file, stores `RunResultFile` pointer in SQLite
14. Runner calls `updateRunStatus(runId, 'completed', { rowCount, sendAttempted, sendSucceeded, sendFailed })`
    - Status is `completed` even if some sends failed — only infrastructure errors cause `failed`

**Back in the UI:**

15. Polling picks up `status: 'running'` — UI shows progress (send counts update as the worker updates run metadata)
16. Polling picks up `status: 'completed'` — polling stops, UI shows final results
17. Run detail page shows:
    - Summary: "47 sent, 3 skipped, 0 failed" with status badge
    - Per-row results table (paginated from NDJSON file): recipient, status, error, provider message ID
    - Expandable error details for failed/skipped rows
18. User can click through skipped rows to understand what went wrong (e.g., "Missing required variable: trial_end_date" for a row where that column was null)

### Cancellation flow

19. If user clicks "Cancel" while run is `pending` or `running`
20. App Shell calls `cancelRun` → sets `status: 'cancelled'` in DB
21. Runner checks status between batches → sees cancelled → stops sending → finalizes results with partial data
22. UI shows "Cancelled" with partial results: "23 of 47 sent before cancellation"

## Acceptance criteria

- [ ] "Run Now" button on job detail page triggers a manual run
- [ ] Run appears with `pending` status immediately
- [ ] Worker picks up the run and transitions to `running`
- [ ] Query executes against BQ and results are cached in NDJSON temp file
- [ ] Each row is sent via the configured provider (Knock workflow trigger, Postmark template send, etc.)
- [ ] Column mapping correctly transforms query columns to template variables
- [ ] Rows with null required variables are skipped (not failed, not sent with empty)
- [ ] Run detail page shows real-time progress via polling (send counts update)
- [ ] Run completes with correct summary: `sendAttempted`, `sendSucceeded`, `sendFailed`
- [ ] Per-row results are paginated from the NDJSON temp file
- [ ] Partial failures don't fail the whole run — status is `completed` with `sendFailed > 0`
- [ ] Run can be cancelled mid-execution
- [ ] Cancelled runs show partial results
- [ ] Run timeout is enforced (`job.timeoutSeconds`)

## Build order

1. **Database schema: runs + run_result_files tables** — Add Drizzle table definitions, migrations. Implement `insertRun`, `claimPendingRun`, `updateRunStatus`, `getRunDetails`, `readRunResults` query helpers. Implement NDJSON file write utilities (`appendRowResults`, `finalizeRunResults`).
2. **Job Engine: worker loop** — `worker.ts` with polling loop, `claimPendingRun`, concurrency control. `startEngine` / `stopEngine` lifecycle.
3. **Job Engine: runner** — `runner.ts` executing the full flow: load job → query → cache → validate → iterate rows → send → record results → update status. Include cancellation checks and timeout enforcement.
4. **Send Providers: implement `send` and `sendBatch`** — Flesh out Knock `send` (workflow trigger), Postmark `send` (template email), Loops `send`. `sendBatch` with native batch for Postmark, sequential for others.
5. **App Shell: trigger + run detail** — "Run Now" button + `triggerJob` server function. `/jobs/:id/runs/:runId` page with polling, progress display, results table with pagination, cancellation button.
6. **Integration test** — Create job → trigger run → verify sends (using provider sandbox/mock) → view results. Test cancellation. Test timeout. Test partial failure (some rows with null required vars).
