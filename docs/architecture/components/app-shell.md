# App

## Purpose

The App Shell is the TanStack Start application — routes, pages, layouts, UI components, auth middleware, and server functions. It's the full-stack outer layer that users interact with. Every user action (creating a connection, writing a job, viewing run history) flows through here.

## Responsibilities

- **Routing and pages** — file-based routes for all UI screens (connections, providers, jobs, runs, settings)
- **Auth middleware** — gate all routes/server functions behind admin password check (session cookie)
- **Server functions** — type-safe RPCs that bridge UI ↔ Database and UI ↔ Job Engine
- **UI components** — forms, tables, SQL editor, job builder, run log viewer
- **Layout and navigation** — sidebar/nav, page chrome, error boundaries
- **Login page** — admin password entry, session creation

## Public interface

The App Shell doesn't expose a programmatic API to other components — it _consumes_ other components. Its "public interface" is the set of routes and server functions that the browser interacts with.

### Routes (pages)

| Route                   | Page              | Description                                                              |
| ----------------------- | ----------------- | ------------------------------------------------------------------------ |
| `/login`                | Login             | Admin password entry                                                     |
| `/`                     | Dashboard         | Overview of recent runs, job status                                      |
| `/connections`          | Connections list  | View/manage warehouse connections                                        |
| `/connections/new`      | New connection    | Add a BQ connection (credentials, project ID)                            |
| `/connections/:id`      | Connection detail | Test connection, view linked jobs                                        |
| `/providers`            | Providers list    | View/manage send providers                                               |
| `/providers/new`        | New provider      | Add a send provider (API key, type)                                      |
| `/providers/:id`        | Provider detail   | Test connection, view linked jobs                                        |
| `/jobs`                 | Jobs list         | View all jobs with status, schedule, last run                            |
| `/jobs/new`             | Job builder       | SQL editor + provider/template picker + column mapping + schedule config |
| `/jobs/:id`             | Job detail        | Job config, run history, trigger manual run, dry-run                     |
| `/jobs/:id/runs/:runId` | Run detail        | Per-row results, send statuses, logs, errors                             |

### Server functions

These are the `createServerFn` wrappers that the UI calls. Organized by domain.

**Connections**

| Function           | Method | Input                      | Output         | Description                       |
| ------------------ | ------ | -------------------------- | -------------- | --------------------------------- |
| `listConnections`  | GET    | —                          | `Connection[]` | List all warehouse connections    |
| `getConnection`    | GET    | `{ id }`                   | `Connection`   | Get a single connection           |
| `createConnection` | POST   | `ConnectionInput`          | `Connection`   | Create a new warehouse connection |
| `updateConnection` | POST   | `{ id } & ConnectionInput` | `Connection`   | Update connection config          |
| `deleteConnection` | POST   | `{ id }`                   | `void`         | Delete a connection               |
| `testConnection`   | POST   | `{ id }`                   | `TestResult`   | Test warehouse connectivity       |

**Providers**

| Function         | Method | Input                    | Output       | Description                |
| ---------------- | ------ | ------------------------ | ------------ | -------------------------- |
| `listProviders`  | GET    | —                        | `Provider[]` | List all send providers    |
| `getProvider`    | GET    | `{ id }`                 | `Provider`   | Get a single provider      |
| `createProvider` | POST   | `ProviderInput`          | `Provider`   | Create a new send provider |
| `updateProvider` | POST   | `{ id } & ProviderInput` | `Provider`   | Update provider config     |
| `deleteProvider` | POST   | `{ id }`                 | `void`       | Delete a provider          |
| `testProvider`   | POST   | `{ id }`                 | `TestResult` | Test provider connectivity |

**Jobs**

| Function       | Method | Input                   | Output                  | Description                                        |
| -------------- | ------ | ----------------------- | ----------------------- | -------------------------------------------------- |
| `listJobs`     | GET    | —                       | `Job[]`                 | List all jobs with last run status                 |
| `getJob`       | GET    | `{ id }`                | `Job & { runs: Run[] }` | Get job with recent run history                    |
| `createJob`    | POST   | `JobInput`              | `Job & DryRunResult`    | Create job, runs dry-run validation                |
| `updateJob`    | POST   | `{ id } & JobInput`     | `Job & DryRunResult`    | Update job, re-validates                           |
| `deleteJob`    | POST   | `{ id }`                | `void`                  | Delete job and its runs                            |
| `triggerJob`   | POST   | `{ id }`                | `Run`                   | Manually trigger a job run                         |
| `dryRunJob`    | POST   | `{ id }`                | `DryRunResult`          | Run validation without sending                     |
| `previewQuery` | POST   | `{ connectionId, sql }` | `QueryPreview`          | Execute SQL and return sample rows + column schema |

**Runs**

| Function    | Method | Input              | Output             | Description                               |
| ----------- | ------ | ------------------ | ------------------ | ----------------------------------------- |
| `getRun`    | GET    | `{ jobId, runId }` | `Run & RunDetails` | Get full run details with per-row results |
| `cancelRun` | POST   | `{ jobId, runId }` | `Run`              | Cancel an in-progress run                 |

**Auth**

| Function | Method | Input          | Output        | Description                           |
| -------- | ------ | -------------- | ------------- | ------------------------------------- |
| `login`  | POST   | `{ password }` | `{ success }` | Validate password, set session cookie |
| `logout` | POST   | —              | `void`        | Clear session cookie                  |

## Dependencies

| Dependency | What it needs                                                   | Reference                      |
| ---------- | --------------------------------------------------------------- | ------------------------------ |
| Database   | All query helpers — CRUD for connections, providers, jobs, runs | [database.md](database.md)     |
| Job Engine | `triggerRun`, `dryRun`, `cancelRun`, `previewQuery`             | [job-engine.md](job-engine.md) |

## State management

**TanStack Query for server state. React state for UI state. Nothing else.**

### Server state (TanStack Query)

All data from SQLite (connections, providers, jobs, runs) is server state managed by TanStack Query. Server functions are the query/mutation functions.

```typescript
// Fetching: server functions as queryFn
const jobs = useQuery({
  queryKey: ['jobs'],
  queryFn: () => listJobs(),
})

// Mutating: invalidate on success to refetch
const trigger = useMutation({
  mutationFn: (jobId: string) => triggerJob({ data: { id: jobId } }),
  onSuccess: (_, jobId) => {
    queryClient.invalidateQueries({ queryKey: ['jobs', jobId] })
  },
})
```

**Query key structure:**

| Key | Data |
|-----|------|
| `['connections']` | All connections |
| `['connections', id]` | Single connection |
| `['providers']` | All providers |
| `['providers', id]` | Single provider |
| `['jobs']` | All jobs with last run |
| `['jobs', id]` | Single job with run history |
| `['jobs', jobId, 'runs', runId]` | Single run with details |

**Polling for run progress:**

```typescript
const run = useQuery({
  queryKey: ['jobs', jobId, 'runs', runId],
  queryFn: () => getRun({ data: { jobId, runId } }),
  refetchInterval: run?.status === 'running' ? 2000 : false,
})
```

Poll every 2 seconds while a run is in progress, stop when it completes. No websockets or SSE needed for v1.

### UI state (React)

Local component state for forms and interactions. No global client store needed.

- **`useState`** — modal open/close, active tab, UI toggles
- **Controlled inputs** — job builder form fields (SQL text, selected provider, column mapping, schedule). Start with controlled inputs, add React Hook Form if complexity warrants it.

### What we don't need

- **Zustand / Jotai / Redux** — no cross-component client state that isn't server data
- **React Context for data** — TanStack Query's cache is the shared data layer
- **Manual SSR hydration** — TanStack Start + Query handle this together

## Internal design notes

**File organization** following TanStack Start conventions:

```
src/
  routes/
    __root.tsx              # Root layout with nav, auth check
    index.tsx               # Dashboard
    login.tsx               # Login page
    connections/
      index.tsx             # List
      new.tsx               # Create form
      $id.tsx               # Detail
    providers/
      index.tsx             # List
      new.tsx               # Create form
      $id.tsx               # Detail
    jobs/
      index.tsx             # List
      new.tsx               # Job builder
      $id.tsx               # Detail + run history
      $id.runs.$runId.tsx   # Run detail
  functions/
    connections.functions.ts
    providers.functions.ts
    jobs.functions.ts
    runs.functions.ts
    auth.functions.ts
  components/
    sql-editor.tsx          # SQL input with syntax highlighting
    column-mapper.tsx       # Map query columns → template variables
    schedule-picker.tsx     # Cron expression builder
    run-status-badge.tsx    # Visual run status
    ...
```

**Auth middleware:** TanStack Start middleware on the root route that checks for a valid session cookie. Redirects to `/login` if missing. The session is a signed cookie (e.g., using `iron-session` or a simple HMAC-signed token).

**SQL editor:** Start simple — a `<textarea>` with monospace font. Can add CodeMirror or Monaco later.

## Resolved decisions

- **Job builder UX flow** — Single page with sections, not a wizard. Wizards are annoying for power users. Layout top-to-bottom: connection + SQL → preview results → provider + template → column mapping (auto-suggested from query columns + declared variables) → schedule → create. The preview step gives instant feedback.
