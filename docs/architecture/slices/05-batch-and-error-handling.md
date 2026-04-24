# Slice 5: Batch + Error Handling

## Goal

Jobs sending to large audiences complete reliably with proper batching, rate limiting, retries on failure, and clear error reporting — including partial failures, provider rate limits, and crash recovery.

## Components involved

| Component | Interface subset used |
|-----------|----------------------|
| [App Shell](../components/app-shell.md) | `/jobs/:id/runs/:runId` (enhanced error display, pagination), `getRun` |
| [Database](../components/database.md) | `claimPendingRun`, `updateRunStatus`, `getRetryableRuns`, `getStuckRuns`, `readRunResults` (pagination), `clearExpiredCache` |
| [Send Providers](../components/send-providers.md) | `sendBatch` (native batch APIs, rate limiting) |
| [Job Engine](../components/job-engine.md) | Runner (batch sending, rate limiting), retry logic, crash recovery, cleanup |

Note: this slice hardens the infrastructure built in Slices 3 and 4. No new UI pages — it improves the runner, adds retry/recovery logic, and enhances the run detail page.

## Flow

### Batch sending with rate limiting

1. Runner executes a query that returns 5,000 rows
2. Runner groups rows into batches based on provider capability:
   - Postmark: batches of 500 (native `sendEmailBatchWithTemplates`)
   - Knock: batches of 50 (native batch trigger)
   - Loops: batches of 10 (sequential sends with concurrency)
3. Between batches, runner enforces per-provider rate limits:
   - Postmark: 40/second → ~80ms delay between individual sends within a batch call
   - Knock: 20/second → 50ms delay
   - Loops: 10/second → 100ms delay
4. Each batch result is streamed to the NDJSON temp file via `appendRowResults`
5. Run metadata is updated periodically (e.g., every batch) so the UI can show progress: "2,340 of 5,000 sent..."
6. Between batches: check cancellation flag and timeout

### Retry on failure

7. A run fails due to a transient error (e.g., provider API returns 503, BQ query times out)
8. Runner catches the error, records it: `updateRunStatus(runId, 'failed', { error: 'Knock API: 503 Service Unavailable' })`
9. Runner checks retry eligibility: `run.attempts < job.maxRetries`
10. If eligible: `updateRunStatus(runId, 'pending', { attempts: run.attempts + 1, nextRetryAt: now + backoff(attempts) })`
11. Backoff calculation: `min(30s * 2^attempts, 15min)` — so: 30s, 60s, 2min, 4min, 8min, 15min, 15min...
12. Worker's `claimPendingRun` query includes `WHERE next_retry_at IS NULL OR next_retry_at <= now` — skips runs that are still in backoff
13. On retry: runner starts fresh (re-runs query, re-sends all rows). Previous run results file is preserved for debugging.

**Important:** Retries re-run the entire job from scratch. This means some recipients may receive duplicate emails on retry. This is acceptable for v1 — transactional emails are generally idempotent (e.g., "your trial expires in 3 days" sent twice is annoying but not harmful). Future improvement: resume from the last successful row using the NDJSON results file as a checkpoint.

### Crash recovery

14. App process dies mid-run (OOM, crash, container restart)
15. On next startup, `startEngine()` runs crash recovery before starting the scheduler
16. Recovery queries for runs with `status = 'running'` via `getStuckRuns()`
17. For each stuck run: mark as `failed` with error "Process restarted during execution"
18. If the run has retry attempts remaining, it's set to `pending` with backoff — the worker will pick it up
19. If max retries exhausted, it stays `failed` — user sees it in run history with the error

### Partial failure handling

20. A run completes but 47 of 5,000 sends failed (provider returned errors for specific recipients)
21. Run status: `completed` (not `failed` — the job itself ran to completion)
22. Run metadata: `sendAttempted: 5000, sendSucceeded: 4950, sendFailed: 47, sendSkipped: 3`
23. UI shows a yellow "Completed with errors" badge
24. Per-row results paginated from NDJSON file — user can filter to "failed" and "skipped" rows
25. Each failed row shows the provider error (e.g., "Invalid email address", "Recipient not found in Knock")
26. Each skipped row shows the validation error (e.g., "Missing required variable: first_name")

### Temp file cleanup

27. On engine startup and every 6 hours, a cleanup task runs
28. Deletes run result files older than `SQLSEND_RETENTION_DAYS` (default: 30)
29. Always preserves the most recent 5 runs per job regardless of age
30. Deletes expired query cache files via `clearExpiredCache()`
31. Logs cleanup results: "Cleaned up 23 run result files (148 MB), 7 cache files (42 MB)"

## Acceptance criteria

### Batching
- [ ] Postmark uses native batch API (up to 500 per call)
- [ ] Knock uses native batch trigger
- [ ] Loops sends sequentially with concurrency control
- [ ] Rate limits are respected per provider (no 429 errors under normal conditions)
- [ ] Run progress updates between batches (UI shows live send count)
- [ ] Large runs (5k+ rows) complete without OOM — results streamed to disk, not held in memory

### Retries
- [ ] Failed runs are automatically retried up to `job.maxRetries` times
- [ ] Exponential backoff between retries (30s, 60s, 2min, 4min...)
- [ ] Backoff caps at 15 minutes
- [ ] Retries don't start until backoff period has elapsed
- [ ] Max retries exhausted → run stays `failed`, no more retry attempts
- [ ] Retry attempt count is visible in the run detail UI

### Crash recovery
- [ ] Runs stuck in `running` after app restart are detected
- [ ] Stuck runs are marked `failed` with "Process restarted during execution" error
- [ ] Stuck runs with remaining retries are automatically retried
- [ ] Recovery runs before scheduler starts (no double-triggering)

### Partial failures
- [ ] Partial send failures don't mark the whole run as `failed`
- [ ] Run detail shows breakdown: succeeded, failed, skipped counts
- [ ] "Completed with errors" badge when `sendFailed > 0`
- [ ] Per-row results are filterable by status (sent, failed, skipped)
- [ ] Failed/skipped rows show specific error messages

### Cleanup
- [ ] Run result files older than retention period are deleted
- [ ] Most recent 5 runs per job are preserved regardless of age
- [ ] Expired cache files are deleted
- [ ] Cleanup runs on startup and periodically (every 6 hours)
- [ ] Cleanup doesn't delete files for runs still in progress

## Build order

1. **Send Providers: implement `sendBatch` properly** — Postmark native batch (chunk into groups of 500), Knock native batch, Loops sequential with concurrency. Add per-provider rate limit delays.
2. **Job Engine: runner batching** — Refactor runner to process rows in batches instead of one-by-one. Configurable batch size per provider. Progress updates between batches. Cancellation + timeout checks between batches.
3. **Job Engine: retry logic** — After run failure, check retry eligibility, calculate backoff, update status to `pending` with `nextRetryAt`. Update `claimPendingRun` to respect `nextRetryAt`.
4. **Job Engine: crash recovery** — `recovery.ts` — query for stuck runs on startup, mark failed, queue retries. Integrate into `startEngine` before scheduler init.
5. **Job Engine: cleanup task** — Periodic task (startup + setInterval 6 hours) that deletes old run result files and expired cache. Respect retention policy and "keep recent 5" rule.
6. **App Shell: enhanced run detail** — Status filter on per-row results (sent/failed/skipped tabs or filter). Retry attempt count display. "Completed with errors" badge. Pagination controls for large result sets.
7. **Integration test** — Test with large result set (mock 1k+ rows). Test retry: simulate provider failure → verify retry with backoff → verify eventual success. Test crash recovery: kill process mid-run → restart → verify recovery. Test cleanup: create old runs → verify files deleted after retention period.
