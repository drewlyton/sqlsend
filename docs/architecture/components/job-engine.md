# Job Engine

## Purpose

The Job Engine is the orchestration brain of SQLSend. It manages the full lifecycle of job execution: scheduling runs via cron, executing them (query → validate → send), handling retries and failures, caching query results, and recording run history. It's the component that wires Warehouse Connectors and Send Providers together.

## Responsibilities

- **Scheduling** — manage cron schedules for jobs, insert pending runs at the right time
- **Run execution** — orchestrate a single run: query the warehouse, validate results, trigger sends row by row or in batches
- **Dry-run validation** — execute a query and verify the result columns satisfy the template's required variables, without sending anything
- **Query preview** — execute SQL against a connection and return sample rows + schema (for the job builder UI)
- **Query result caching** — cache results for verification/testing, avoid re-running expensive queries
- **Retry logic** — handle failed runs with exponential backoff
- **Crash recovery** — on startup, detect and handle runs stuck in `running` state
- **Worker loop** — poll for pending runs and execute them with concurrency control
- **Run cancellation** — allow cancelling an in-progress run

## Public interface

These are the functions the App Shell calls via server functions.

### Engine lifecycle

| Function | Signature | Description |
|----------|-----------|-------------|
| `startEngine` | `() → void` | Start the scheduler and worker loop. Called once on app startup. |
| `stopEngine` | `() → void` | Gracefully stop: finish current runs, stop accepting new ones. Called on shutdown. |

### Job operations

| Function | Signature | Description |
|----------|-----------|-------------|
| `triggerRun` | `(jobId: string) → Run` | Manually trigger a job run. Inserts a pending run and returns it. |
| `cancelRun` | `(runId: string) → Run` | Cancel an in-progress or pending run. |
| `dryRun` | `(jobId: string) → DryRunResult` | Execute the job's query and validate columns against template variables. Does not send. |
| `previewQuery` | `(connectionId: string, sql: string) → QueryPreview` | Execute SQL and return sample rows + column schema. Used by the job builder. |

### Schedule management

| Function | Signature | Description |
|----------|-----------|-------------|
| `syncSchedule` | `(jobId: string) → void` | Update the in-memory cron schedule for a job (call after job create/update/delete). |
| `removeSchedule` | `(jobId: string) → void` | Remove a job's cron schedule from the scheduler. |

### Types

```typescript
type DryRunResult = {
  valid: boolean
  queryColumns: ColumnSchema[]             // What the query returns
  requiredVariables: TemplateVariable[]     // What the template needs
  missingVariables: string[]               // Variables the template needs but the query doesn't provide
  unmappedColumns: string[]                // Query columns not mapped to any variable
  sampleRows: Record<string, unknown>[]    // First N rows for preview
  rowCount: number
  error?: string                           // Query execution error if any
}

type QueryPreview = {
  columns: ColumnSchema[]
  rows: Record<string, unknown>[]
  rowCount: number
  durationMs: number
  bytesProcessed?: number  // Surfaced in UI as cost estimate for BQ
  error?: string
}
```

## Dependencies

| Dependency | What it needs | Reference |
|------------|---------------|-----------|
| Database | `claimPendingRun`, `updateRunStatus`, `insertRowResult`, `getScheduledJobs`, `getJobById`, `getCachedQueryResult`, `setCachedQueryResult`, `getStuckRuns` | [database.md](database.md) |
| Warehouse Connectors | `createConnector`, `executeQuery`, `getQuerySchema` | [warehouse-connectors.md](warehouse-connectors.md) |
| Send Providers | `createProvider`, `send`, `sendBatch`, `getTemplateVariables` | [send-providers.md](send-providers.md) |

## Internal design notes

**File layout:**

```
src/
  engine/
    index.ts              # startEngine, stopEngine — top-level lifecycle
    scheduler.ts          # Cron schedule management (croner)
    worker.ts             # Polling loop that claims and executes runs
    runner.ts             # Executes a single run (query → validate → send)
    dry-run.ts            # Dry-run validation logic
    preview.ts            # Query preview logic
    cache.ts              # Query result caching logic
    recovery.ts           # Crash recovery (startup check for stuck runs)
```

**Scheduler (`scheduler.ts`):**

- Uses `croner` to manage cron jobs in memory
- On startup: load all enabled jobs with cron schedules from DB, create a `Cron` instance for each
- When a cron fires: insert a `pending` run into the DB (the worker picks it up)
- `syncSchedule` / `removeSchedule` keep in-memory crons in sync when jobs are created/updated/deleted
- The scheduler never executes jobs directly — it only creates pending runs

**Worker (`worker.ts`):**

```
loop:
  runs = claimPendingRun(concurrencyLimit)
  for each run:
    spawn executeRun(run) // concurrent, up to limit
  sleep(pollIntervalMs)   // e.g. 2 seconds
```

- Polls the DB for pending runs on an interval
- Claims up to N runs atomically (using the DB's `claimPendingRun`)
- Executes each run concurrently (but limited to N at a time)
- Default concurrency: 3 runs. Configurable via env var.

**Runner (`runner.ts`) — single run execution:**

```
1. Load job config (connection, provider, SQL, mapping, template)
2. Create warehouse connector from connection config
3. Execute SQL query
4. Cache the result
5. Create send provider from provider config
6. Validate: check query columns contain all mapped variables
7. For each row (or batch):
   a. Map columns to template variables using job.columnMapping
   b. Extract recipient (email, id, name) from row
   c. Call provider.send() or provider.sendBatch()
   d. Record RowResult (success/failure)
8. Update run status: completed (if all sent) or failed (if errors)
9. Record final metadata: rowCount, sendAttempted, sendSucceeded, sendFailed
```

**Dry-run (`dry-run.ts`):**

```
1. Load job config
2. Create warehouse connector
3. Call getQuerySchema(sql) — cheap, no data scanned (BQ dry run)
4. Get template variables:
   a. Try provider.getTemplateVariables(templateId)
   b. If null, use user-declared variables from job config
5. Compare query columns (after column mapping) against required variables
6. Also execute query with LIMIT 5 to get sample rows for preview
7. Return DryRunResult
```

**Retry logic:**

- When a run fails, check `attempts < job.maxRetries`
- If retriable: set `status = 'pending'`, increment `attempts`, set `nextRetryAt = now + backoff(attempts)`
- Backoff: exponential, e.g., `min(30s * 2^attempts, 15min)`
- The worker's claim query skips runs where `nextRetryAt > now`

**Crash recovery (`recovery.ts`):**

- On startup, query for runs with `status = 'running'`
- These were in-flight when the process died
- Strategy: mark them as `failed` with error "Process restarted during execution". They'll retry if attempts allow.
- Could be smarter later (check which rows already sent via RowResults), but simple fail + retry is safe for v1.

**Query caching (`cache.ts`):**

- Hash the SQL + connection ID to create a cache key
- Before executing a query, check the cache
- If hit and not expired, return cached result
- If miss, execute query, store result with configurable TTL
- Used by the runner (avoid re-querying if a retry happens quickly) and by dry-run (preview data)
- TTL default: 5 minutes. Configurable per job or globally.

**Run cancellation:**

- Set `status = 'cancelled'` in DB
- The runner checks run status between batch sends — if cancelled, stop sending and update metadata
- Already-sent rows remain sent (can't unsend email)

## Resolved decisions

- **Concurrency model** — Node async/await is sufficient. All work is I/O-bound (HTTP calls to BQ and email providers). No worker threads needed.
- **Partial failure semantics** — Run status is `completed` if the job ran to completion, even if some sends failed. The run metadata tells the story: `sendSucceeded: 90, sendFailed: 10`. Mark `failed` only for infrastructure errors (query failure, auth failure, crash). The UI shows a yellow "completed with errors" badge when `sendFailed > 0`.
- **Run timeout** — Default 1 hour, configurable per job via `timeoutSeconds` field on the Job type. If a run exceeds the timeout, it's cancelled and marked `failed` with error "Run timed out." Already-sent rows remain sent.
- **Column mapping validation at send time** — If a required variable is `null` for a row, skip that row and record it as `skipped` with error "Missing required variable: {name}". Don't fail the entire run over one bad row. The run detail UI shows skipped rows so the user can fix their query.
