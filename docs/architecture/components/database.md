# Database

## Purpose

The Database component owns all persistence — the SQLite schema, Drizzle ORM configuration, migrations, and query helpers. Every other component that needs to read or write state goes through this layer. It's the single source of truth for connections, providers, jobs, runs, cached query results, and app settings.

## Responsibilities

- **Schema definition** — Drizzle ORM table definitions for all domain objects
- **Migrations** — schema versioning so self-hosters can upgrade safely
- **Query helpers** — typed functions for all CRUD operations and common queries
- **Job queue operations** — claim pending runs, update run status, record per-row results (the SQLite-as-queue pattern)
- **Query result caching** — store/retrieve cached warehouse query results for verification and testing
- **Credential storage** — store warehouse credentials and provider API keys

## Public interface

### Query helpers — Connections

| Function | Signature | Description |
|----------|-----------|-------------|
| `getAllConnections` | `() → Connection[]` | List all warehouse connections |
| `getConnectionById` | `(id: string) → Connection \| null` | Get a single connection |
| `insertConnection` | `(input: ConnectionInsert) → Connection` | Create a connection |
| `updateConnection` | `(id: string, input: ConnectionUpdate) → Connection` | Update a connection |
| `deleteConnection` | `(id: string) → void` | Soft delete a connection (sets `deletedAt`) |

### Query helpers — Providers

| Function | Signature | Description |
|----------|-----------|-------------|
| `getAllProviders` | `() → Provider[]` | List all send providers |
| `getProviderById` | `(id: string) → Provider \| null` | Get a single provider |
| `insertProvider` | `(input: ProviderInsert) → Provider` | Create a provider |
| `updateProvider` | `(id: string, input: ProviderUpdate) → Provider` | Update a provider |
| `deleteProvider` | `(id: string) → void` | Soft delete a provider (sets `deletedAt`) |

### Query helpers — Jobs

| Function | Signature | Description |
|----------|-----------|-------------|
| `getAllJobs` | `() → JobWithLastRun[]` | List all jobs with their last run status |
| `getJobById` | `(id: string) → Job \| null` | Get a single job |
| `getJobWithRuns` | `(id: string) → Job & { runs: Run[] } \| null` | Get job with recent run history |
| `getScheduledJobs` | `() → Job[]` | Get all jobs with a cron schedule (for scheduler startup) |
| `insertJob` | `(input: JobInsert) → Job` | Create a job |
| `updateJob` | `(id: string, input: JobUpdate) → Job` | Update a job |
| `deleteJob` | `(id: string) → void` | Soft delete a job (sets `deletedAt`, disables schedule). Runs are preserved. |

### Query helpers — Runs (job queue)

| Function | Signature | Description |
|----------|-----------|-------------|
| `insertRun` | `(input: RunInsert) → Run` | Create a pending run |
| `claimPendingRun` | `(limit: number) → Run \| null` | Atomically claim the next pending run (sets status to `running`) |
| `getRunById` | `(jobId: string, runId: string) → Run \| null` | Get a single run |
| `getRunDetails` | `(runId: string) → Run & { resultFile: RunResultFile \| null }` | Get run with pointer to results file |
| `readRunResults` | `(filePath: string, options?: { offset?: number, limit?: number }) → RowResult[]` | Read row results from temp file (supports pagination) |
| `updateRunStatus` | `(runId: string, status: RunStatus, metadata?: RunMetadata) → Run` | Update run status and metadata |
| `appendRowResult` | `(runId: string, result: RowResultInsert) → void` | Append a single row result to the run's temp file |
| `appendRowResults` | `(runId: string, results: RowResultInsert[]) → void` | Append batch of row results to temp file |
| `finalizeRunResults` | `(runId: string) → RunResultFile` | Close the temp file and store the pointer in SQLite |
| `getStuckRuns` | `() → Run[]` | Find runs in `running` state (for crash recovery on startup) |
| `getRetryableRuns` | `(now: Date) → Run[]` | Find failed runs eligible for retry (attempts < max, backoff elapsed) |

### Query helpers — Query cache

| Function | Signature | Description |
|----------|-----------|-------------|
| `getCachedQueryResult` | `(queryHash: string) → CachedResultMeta \| null` | Get cached result metadata by query hash (returns null if expired) |
| `readCachedRows` | `(filePath: string, options?: { offset?: number, limit?: number }) → Record<string, unknown>[]` | Read rows from cache temp file (supports pagination) |
| `setCachedQueryResult` | `(queryHash: string, columns: ColumnSchema[], rows: Record<string, unknown>[], ttlSeconds: number) → CachedResultMeta` | Write rows to temp file, store metadata in SQLite |
| `clearExpiredCache` | `() → number` | Delete expired cache entries and their temp files, return count deleted |

### Query helpers — Settings

| Function | Signature | Description |
|----------|-----------|-------------|
| `getSetting` | `(key: string) → string \| null` | Get an app setting |
| `setSetting` | `(key: string, value: string) → void` | Set an app setting |

### Types

```typescript
// Connection
type Connection = {
  id: string
  name: string
  type: 'bigquery' // extensible: 'snowflake' | 'redshift' | ...
  config: Record<string, unknown> // BQ: { projectId, datasetId, serviceAccountKey }
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
}

// Provider
type Provider = {
  id: string
  name: string
  type: 'knock' | 'postmark' | 'loops' // extensible
  config: Record<string, unknown> // provider-specific: { apiKey, ... }
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
}

// Job
type Job = {
  id: string
  name: string
  connectionId: string
  providerId: string
  sql: string
  templateId: string // provider's template/workflow ID
  columnMapping: Record<string, string> // queryColumn → templateVariable
  schedule: string | null // cron expression, null = manual only
  enabled: boolean
  maxRetries: number
  maxRows: number         // max rows to fetch from query (default: 10000)
  timeoutSeconds: number  // max run duration (default: 3600)
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
}

// Run
type RunStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled'

type Run = {
  id: string
  jobId: string
  status: RunStatus
  trigger: 'scheduled' | 'manual'
  rowCount: number | null
  sendAttempted: number
  sendSucceeded: number
  sendFailed: number
  attempts: number
  nextRetryAt: Date | null
  startedAt: Date | null
  completedAt: Date | null
  error: string | null
  createdAt: Date
}

// RowResult — per-row send results stored in temp files, not in SQLite
// SQLite stores a pointer to the file. See "File-backed storage" below.
type RowResult = {
  id: string
  runId: string
  rowIndex: number
  recipientId: string // email or user ID sent to
  status: 'sent' | 'failed' | 'skipped'
  error: string | null
  providerResponse: Record<string, unknown> | null
  createdAt: Date
}

// RunResultFile — SQLite stores this pointer, actual RowResults are in the file
type RunResultFile = {
  runId: string
  filePath: string      // path to NDJSON temp file on disk
  rowCount: number
  sizeBytes: number
  createdAt: Date
}

// CachedResult — metadata in SQLite, actual rows in a temp file
type CachedResultMeta = {
  queryHash: string
  columns: { name: string; type: string }[]
  rowCount: number
  filePath: string      // path to NDJSON temp file with actual row data
  cachedAt: Date
  expiresAt: Date
}
```

## Dependencies

None. Database is a leaf node — other components depend on it, not the other way around.

## Internal design notes

**Drizzle ORM with SQLite.** Use `drizzle-orm` with `better-sqlite3` driver (synchronous, fast, well-supported). Define schema in `src/db/schema.ts`, export table objects.

**File layout:**

```
src/
  db/
    index.ts            # Drizzle instance, db connection
    schema.ts           # All table definitions
    migrate.ts          # Migration runner (runs on app startup)
    migrations/         # Generated migration SQL files
    queries/
      connections.ts    # Connection query helpers
      providers.ts      # Provider query helpers
      jobs.ts           # Job query helpers
      runs.ts           # Run + row result query helpers
      cache.ts          # Query cache helpers
      files.ts          # Temp file read/write utilities
      settings.ts       # Settings helpers
```

**Soft delete.** All top-level domain objects (connections, providers, jobs) use soft delete via a `deletedAt` timestamp column. All list queries filter `WHERE deleted_at IS NULL` by default. Benefits:

- Run history is always preserved — you can see what a deleted job did
- Accidental deletes are recoverable
- Foreign key integrity is maintained (runs reference jobs that still exist)
- Can add an "archived" UI section later showing deleted items

**File-backed storage for large data.** SQLite stores metadata and pointers. Actual row data lives in NDJSON (newline-delimited JSON) temp files on disk. This keeps the SQLite database small and fast while supporting large query results and send logs.

Two categories of file-backed data:

1. **Query result cache** — warehouse query results written to temp files. SQLite `cached_results` table stores metadata (hash, columns, row count, expiry) + file path.
2. **Run row results** — per-row send results (sent/failed/skipped) written to temp files during execution. SQLite `run_result_files` table stores the pointer + summary stats.

**Temp file layout:**

```
data/
  sqlsend.db                          # SQLite database
  cache/
    <query-hash>.ndjson               # Cached query results
  runs/
    <run-id>/
      results.ndjson                  # Per-row send results
```

**NDJSON format.** One JSON object per line. Supports streaming writes (append during execution) and paginated reads (seek to line offset). Easy to inspect manually. Example:

```
{"rowIndex":0,"recipientId":"alice@example.com","status":"sent","providerMessageId":"msg_abc"}
{"rowIndex":1,"recipientId":"bob@example.com","status":"failed","error":"rate limited"}
```

**File read with pagination.** `readRunResults(filePath, { offset: 100, limit: 50 })` reads lines 100-149 from the NDJSON file. For the UI, this means the run detail page can paginate through results without loading everything into memory.

**Cleanup.** `clearExpiredCache` deletes both the SQLite metadata row and the temp file on disk. A periodic cleanup task (e.g., on engine startup + hourly) handles orphaned files.

**Job queue pattern:** The `claimPendingRun` function uses an atomic UPDATE + SELECT pattern:

```sql
UPDATE runs
SET status = 'running', started_at = CURRENT_TIMESTAMP
WHERE id = (
  SELECT id FROM runs
  WHERE status = 'pending'
    AND (next_retry_at IS NULL OR next_retry_at <= CURRENT_TIMESTAMP)
  ORDER BY created_at ASC
  LIMIT 1
)
RETURNING *
```

This is safe for single-process SQLite — no race conditions since SQLite serializes writes.

**Credential storage:** Store `config` columns as plaintext JSON. Credential security (encryption at rest) is handled by deployment infrastructure (encrypted volumes, Docker secrets). The insert/read query helpers provide a clean boundary to add app-level encryption later if needed.

**Migrations:** Use Drizzle Kit's migration generator. Run pending migrations on app startup before accepting requests.

## Resolved decisions

- **Temp file retention policy** — Default 30 days, configurable via `SQLSEND_RETENTION_DAYS` env var. Cleanup runs on engine startup + every 6 hours. The most recent 5 runs per job are always kept regardless of age so you can always see recent history.
- **Credential storage** — Plaintext JSON in SQLite. Encryption at rest is a deployment infrastructure concern (encrypted volumes, secret managers), not application-level. The insert/read helpers provide a clean boundary to add app-level encryption later if needed.
- **Docker volume mapping** — The `data/` directory (SQLite + temp files) is a Docker volume. `docker-compose.yml` maps `./data:/app/data`. Documented in the deployment section.
