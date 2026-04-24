# SQLSend Architecture

## What is SQLSend?

SQLSend is an open-source, self-hostable tool that lets you send transactional emails to audiences defined by SQL queries against your data warehouse.

You bring a warehouse connection (BigQuery today, more later), a send provider (Knock, Postmark, Loops), and a SQL query that defines your audience. SQLSend runs the query, validates the results contain everything the email template needs, and triggers sends — on a schedule, as a one-off, or in batches.

Think of it as the glue between your data warehouse and your transactional email infrastructure. No more DAG-to-temp-table-to-Knock pipelines, no more one-off scripts.

## Goals

- **Free, open source, self-hostable** — Posthog model. Docker Compose, single container, no vendor lock-in.
- **Warehouse-native** — connect directly to BQ (and eventually Snowflake, Redshift, etc.), cache query results for verification/testing, validate data before sending.
- **Provider-agnostic** — pluggable send providers. Provider owns the template, SQLSend owns the orchestration.
- **Full management UI** — paste SQL, pick a provider + template, map columns to variables, schedule, monitor. The UI is the product.

## Tech stack

| Layer            | Choice                  | Rationale                                                                                       |
| ---------------- | ----------------------- | ----------------------------------------------------------------------------------------------- |
| Framework        | TanStack Start (React)  | Full-stack TypeScript, SSR, server functions, file-based routing, Vite-powered                  |
| Database         | SQLite (Drizzle ORM)    | Zero-config, single file, perfect for self-hosted single-tenant                                 |
| Scheduling       | `croner`                | Lightweight in-process cron. No Redis, no external deps                                         |
| Job queue        | SQLite-backed           | Run table doubles as queue (status machine). Crash recovery, retries, concurrency — all via SQL |
| Containerization | Docker / Docker Compose | Single-service deployment for self-hosters                                                      |

## Auth model

Single admin password set via environment variable. Login screen gates access to the UI and API. No user accounts, no roles, no sessions complexity. Enterprises layer network-level auth on top (Tailscale, Cloudflare Access, etc.).

Auto-generated password on first run if not set, stored in SQLite. Same pattern as Argo CD.

---

## Components

| Component                                                  | Purpose                                                              | Details                                                                                            |
| ---------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [App Shell](components/app-shell.md)                       | TanStack Start routes, pages, UI, auth middleware, server functions  | The full-stack outer layer users interact with                                                     |
| [Database](components/database.md)                         | SQLite schema, Drizzle ORM, migrations, query helpers                | All persistence — connections, providers, jobs, runs                                               |
| [Warehouse Connectors](components/warehouse-connectors.md) | Pluggable interface for querying data warehouses + BQ implementation | Query execution, schema introspection, result caching                                              |
| [Send Providers](components/send-providers.md)             | Pluggable interface for triggering sends + provider implementations  | Knock, Postmark, Loops, SendGrid — each with their own API shape using provider SDK when available |
| [Job Engine](components/job-engine.md)                     | Scheduler, runner, dry-run validation, run history/logging           | The core orchestration brain                                                                       |

## Dependencies

```
App Shell ──→ Database
App Shell ──→ Job Engine
                │
Job Engine ──→ Database
Job Engine ──→ Warehouse Connectors ──→ (BigQuery)
Job Engine ──→ Send Providers ──→ (Knock, Postmark, Loops, SendGrid)
```

Warehouse Connectors and Send Providers are leaf nodes — no internal dependencies, only external services. Job Engine is the orchestrator that wires them together. App Shell is the user-facing layer on top.

## Core domain objects

| Object         | What it represents                                                                                              |
| -------------- | --------------------------------------------------------------------------------------------------------------- |
| **Connection** | A warehouse connection — BQ project ID, service account credentials, dataset                                    |
| **Provider**   | A send provider config — API key, provider type (Knock, SendGrid, etc.)                                         |
| **Job**        | The core unit: SQL query + connection + provider + template/workflow ID + column-to-variable mapping + schedule |
| **Run**        | A single execution of a job: status, row count, sends attempted/succeeded/failed, logs, timestamps              |

## Job execution model

```
croner (cron expressions)
    │
    ↓ triggers
SQLite job queue (runs table as state machine)
    │
    ↓ polls
In-process worker
    │
    ├─→ Warehouse Connector: execute SQL query
    │       ↓
    │   Cache results in SQLite
    │       ↓
    ├─→ Validate: query columns ⊇ template required variables
    │       ↓
    └─→ Send Provider: trigger send for each row/batch
            ↓
        Update run status + logs
```

**Run states:** `pending → running → completed | failed`

**Crash recovery:** On startup, find runs stuck in `running` and either retry or mark failed.

**Retries:** Increment `attempts` column, re-set to `pending` with backoff timestamp.

**Concurrency:** Worker picks up at most N runs at a time (`SELECT ... WHERE status = 'pending' LIMIT N`).

## Vertical slices

Build and validate in this order. Each slice is a thin end-to-end path that proves integration works.

| #   | Slice                                                           | Components                                | What it proves                                                                  |
| --- | --------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------- |
| 1   | [Connect + query](slices/01-connect-and-query.md)               | App Shell, Database, Warehouse Connectors | Add a BQ connection, paste SQL, see results in the UI                           |
| 2   | [Provider + dry run](slices/02-provider-and-dry-run.md)         | + Send Providers, Job Engine (validation) | Connect a send provider, create a job, dry-run validates columns match template |
| 3   | [One-off send](slices/03-one-off-send.md)                       | + Job Engine (runner)                     | Trigger a manual job, emails send, view run results/logs                        |
| 4   | [Scheduled jobs](slices/04-scheduled-jobs.md)                   | + Job Engine (scheduler)                  | Cron-based recurring job runs automatically                                     |
| 5   | [Batch + error handling](slices/05-batch-and-error-handling.md) | Job Engine (full)                         | Large result sets, batched sends, partial failures, retries                     |

## Cross-cutting concerns

### Error handling

Every component surfaces errors as typed results (not thrown exceptions) so the App Shell can display them meaningfully. Job runs record per-row send failures without aborting the entire run.

### Configuration

All config via environment variables for Docker deployment:

- `SQLSEND_ADMIN_PASSWORD` — admin login password
- `SQLSEND_DATABASE_PATH` — SQLite file location (default: `./data/sqlsend.db`)
- `SQLSEND_PORT` — HTTP port (default: `4321`)
- `SQLSEND_SECRET_KEY` — reserved for future use (app-level credential encryption)
- `SQLSEND_RETENTION_DAYS` — how long to keep run result files (default: `30`)

Warehouse credentials and provider API keys are stored as JSON in SQLite. Encryption at rest should be handled at the infrastructure level (encrypted volumes, Docker secrets, secret managers). The `data/` directory contains sensitive credentials and should be protected accordingly.

The `data/` directory (SQLite DB + temp files) must be a Docker volume to persist across container restarts. The `docker-compose.yml` maps `./data:/app/data`.

### Logging

Structured JSON logs to stdout (12-factor). Job run logs stored in SQLite for UI display.

### Observability

Not in v1. The run history UI is the observability layer for now.

## Constraints and assumptions

- **Single-tenant, single-instance.** No horizontal scaling, no multi-tenancy. One SQLite file, one process.
- **Low job volume.** Designed for tens of jobs running hourly/daily, not thousands per second. SQLite polling is fine.
- **Provider rate limits are the bottleneck.** SQLSend should respect provider rate limits but doesn't need to be the fastest sender — the providers throttle you anyway.
- **BQ is the only warehouse for v1.** Connector interface is pluggable, but only BQ ships initially.
- **Provider owns templates.** SQLSend never renders email HTML. It passes variables to the provider's template/workflow.

## Resolved decisions

Decisions that were previously open questions:

- **Query result caching** — NDJSON temp files on disk with SQLite metadata pointers. See [database.md](components/database.md) for details.
- **Credential storage** — Plaintext JSON in SQLite. Encryption at rest is a deployment infrastructure concern. App-level encryption can be added later at the query helper boundary if needed.
- **Provider template introspection** — User always declares required variables when creating a job. If a provider API supports introspection, it pre-fills the list as a convenience — but the user can always edit. Consistent regardless of provider capability.
- **Batch semantics** — "Batch" = iterating rows with controlled concurrency (e.g., 10 concurrent sends). If a provider has a native batch API (e.g., Postmark up to 500/call), the `sendBatch` implementation groups rows and uses it. From the Job Engine's perspective, it's always "here are N rows, send them."
- **One-off jobs** — A one-off is just a job with `schedule: null` that you trigger manually via the UI. Not a separate concept. The job persists so you can see run history, re-trigger, or tweak SQL.
