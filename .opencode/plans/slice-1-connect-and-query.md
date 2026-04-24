# Slice 1: Connect + Query — Implementation Plan

## Overview

This plan implements the first vertical slice of SQLSend: a user can log in, add a BigQuery warehouse connection, test it, save it, then paste a SQL query and see results in the UI. It covers project scaffolding, the SQLite database layer, auth, the BigQuery connector, and all connection/query-preview UI pages. The project directory is currently empty (greenfield).

## Tasks

### 1. Scaffold the TanStack Start project

**Files:** `package.json` (create), `tsconfig.json` (create), `app.config.ts` (create), `src/routes/__root.tsx` (create), `src/routes/index.tsx` (create), `src/router.tsx` (create), `src/client.tsx` (create), `src/server.tsx` (create), `.env.example` (create), `.gitignore` (create)
**Depends on:** None

Initialize a TanStack Start project with the standard scaffolding:

- Run `npx create-start@latest` or manually set up `package.json` with dependencies: `@tanstack/react-start`, `@tanstack/react-router`, `@tanstack/react-query`, `react`, `react-dom`, `vinxi`, `vite`
- Dev dependencies: `typescript`, `@types/react`, `@types/react-dom`, `drizzle-kit`
- Create `app.config.ts` with the TanStack Start / Vinxi app config (server preset: node, Vite-powered)
- Create `tsconfig.json` with strict mode, path aliases (`~/*` → `src/*`)
- Create `src/router.tsx` — instantiate `createRouter` with route tree
- Create `src/client.tsx` — client entry point (`hydrateRoot`)
- Create `src/server.tsx` — server entry point (SSR handler)
- Create `src/routes/__root.tsx` — root layout with a basic shell (sidebar placeholder, `<Outlet />`)
- Create `src/routes/index.tsx` — placeholder dashboard page ("Welcome to SQLSend")
- Create `.env.example` listing: `SQLSEND_ADMIN_PASSWORD`, `SQLSEND_DATABASE_PATH`, `SQLSEND_PORT`
- Create `.gitignore` — node_modules, dist, .vinxi, data/

Verify: `npm run dev` starts the app, navigating to `http://localhost:4321` shows the placeholder page.

**Why:** Every subsequent task needs a running app to build on.

---

### 2. Set up SQLite with Drizzle ORM and the `connections` table

**Files:** `src/db/index.ts` (create), `src/db/schema.ts` (create), `src/db/migrate.ts` (create), `drizzle.config.ts` (create)
**Depends on:** Task 1

Install dependencies: `drizzle-orm`, `better-sqlite3`, `@types/better-sqlite3`, `drizzle-kit`

**`src/db/schema.ts`** — Define the `connections` table:
- `id` — text, primary key, default to `nanoid()` or `crypto.randomUUID()`
- `name` — text, not null
- `type` — text, not null (values: `'bigquery'`)
- `config` — text, not null (JSON string)
- `created_at` — integer (unix timestamp), not null, default `Date.now()`
- `updated_at` — integer (unix timestamp), not null, default `Date.now()`
- `deleted_at` — integer (unix timestamp), nullable

Export the table definition and inferred insert/select types using Drizzle's `$inferInsert` / `$inferSelect`.

**`src/db/index.ts`** — Create and export the Drizzle instance:
- Read `SQLSEND_DATABASE_PATH` env var (default: `./data/sqlsend.db`)
- Ensure the `data/` directory exists (`mkdirSync` recursive)
- Instantiate `better-sqlite3` with the path
- Enable WAL mode (`PRAGMA journal_mode=WAL`)
- Export `db = drizzle(sqlite, { schema })`

**`src/db/migrate.ts`** — Export a `runMigrations()` function:
- Uses `drizzle-kit` migrate API to run pending migrations from `src/db/migrations/`
- Called on app startup

**`drizzle.config.ts`** — Drizzle Kit config pointing at `src/db/schema.ts`, dialect `sqlite`, output `src/db/migrations`

Generate the initial migration: `npx drizzle-kit generate`

Verify: Import `db` in a test script, confirm the `connections` table exists after migration.

**Why:** The database is the persistence foundation — every server function depends on it.

---

### 3. ~~Implement credential encryption utilities~~ — SKIPPED

**Decision:** Application-level encryption of stored credentials is deferred. Credential security (encryption at rest) should be handled by deployment infrastructure (encrypted volumes, Docker secrets, secret managers). The `config` column stores plaintext JSON. If app-level encryption is needed later, it slots in at the `insertConnection`/`getConnectionById` boundary with no schema changes.

---

### 4. Implement connection query helpers

**Files:** `src/db/queries/connections.ts` (create)
**Depends on:** Task 2

Create typed query helper functions for the `connections` table:

**`insertConnection(input: { name, type, config }): Connection`**
- Generate a UUID for `id`
- Call `JSON.stringify(config)` on the config before storing
- Insert row into `connections` table
- Return the inserted row

**`getConnectionById(id: string): Connection | null`**
- Select from `connections` where `id = ?` AND `deleted_at IS NULL`
- Parse the JSON `config` field
- Return the typed `Connection` object or null

**`getAllConnections(): Connection[]`**
- Select all from `connections` where `deleted_at IS NULL`, ordered by `created_at DESC`
- Parse each JSON config field
- Return array of `Connection` objects

**`deleteConnection(id: string): void`**
- Update `deleted_at = Date.now()` where `id = ?`

Define a `Connection` TypeScript type that matches the architecture spec (id, name, type, config as `Record<string, unknown>`, createdAt, updatedAt, deletedAt). Map between the DB row (snake_case, unix timestamps, JSON config string) and the domain type (camelCase, Date objects, parsed config object) in each helper.

Verify: Write unit tests — insert a connection, retrieve it by ID, list all, soft-delete, confirm deleted connections don't appear in list.

**Why:** Server functions need these helpers to persist and retrieve connections.

---

### 5. Implement auth middleware and login page

**Files:** `src/functions/auth.functions.ts` (create), `src/routes/login.tsx` (create), `src/routes/__root.tsx` (modify), `src/lib/session.ts` (create)
**Depends on:** Task 1

Install dependency: `iron-session` (or implement a simpler HMAC-signed cookie — `iron-session` is recommended for simplicity).

**`src/lib/session.ts`** — Session utilities:
- Define session shape: `{ isAuthenticated: boolean }`
- Export `getSession(request)` and `setSession(response, data)` using `iron-session` with cookie name `sqlsend_session`
- Cookie password derived from `SQLSEND_ADMIN_PASSWORD` env var (or a generated fallback for dev)
- Cookie options: httpOnly, secure in production, sameSite lax, path `/`

**`src/functions/auth.functions.ts`** — Server functions:
- `login` — `createServerFn({ method: 'POST' })`. Accepts `{ password: string }`. Compare against `SQLSEND_ADMIN_PASSWORD` env var. If match, set session cookie with `isAuthenticated: true`, return `{ success: true }`. If no match, return `{ success: false, error: 'Invalid password' }`. If `SQLSEND_ADMIN_PASSWORD` is not set, generate a random password on first run, store it via a `setSetting('admin_password', generated)` call (requires the settings table — for now, just require the env var and return an error if unset).
- `logout` — `createServerFn({ method: 'POST' })`. Clear the session cookie.

**`src/routes/__root.tsx`** (modify) — Add auth middleware:
- In the root route's `beforeLoad`, check the session cookie via `getSession()`
- If not authenticated and the current path is not `/login`, redirect to `/login`
- If authenticated and path is `/login`, redirect to `/`
- Pass `isAuthenticated` to route context so child routes can access it

**`src/routes/login.tsx`** — Login page:
- Simple form: password input + "Log in" button
- On submit, call the `login` server function
- On success, redirect to `/` (use `useNavigate`)
- On failure, show error message below the form
- Minimal styling — centered card layout

Verify: Start the app, confirm you're redirected to `/login`. Enter the correct password (from env var), confirm redirect to dashboard. Refresh — session persists. Log out — redirected back to login.

**Why:** Auth gates all other pages — it must be in place before building connection UI.

---

### 6. Implement the warehouse connector interface and BigQuery connector

**Files:** `src/connectors/types.ts` (create), `src/connectors/factory.ts` (create), `src/connectors/bigquery/index.ts` (create), `src/connectors/bigquery/config.ts` (create), `src/connectors/bigquery/type-map.ts` (create)
**Depends on:** Task 1

Install dependency: `@google-cloud/bigquery`, `zod`

**`src/connectors/types.ts`** — Define the shared types exactly as specified in the architecture:
- `WarehouseConnector` interface with `executeQuery`, `getQuerySchema`, `testConnection`
- `QueryOptions`, `QueryResult`, `ColumnSchema`, `TestResult` types
- `ConnectionType` union type (`'bigquery'`)

**`src/connectors/bigquery/config.ts`** — Zod schema for BigQuery config:
- `BigQueryConfigSchema` — validates `{ projectId: string, serviceAccountKey: string, defaultDataset?: string, location?: string }`
- `serviceAccountKey` must be valid JSON (parse it in a `.refine()` or `.transform()`)
- Export `BigQueryConfig` type inferred from the schema
- Export a `validateBigQueryConfig(config: unknown): BigQueryConfig` function that parses and throws descriptive errors

**`src/connectors/bigquery/type-map.ts`** — Mapping from BQ native types to normalized types:
- `STRING` → `'string'`, `INT64/FLOAT64/NUMERIC/BIGNUMERIC` → `'number'`, `BOOL` → `'boolean'`, `DATE/DATETIME/TIMESTAMP` → `'date'`, `STRUCT/JSON/RECORD` → `'json'`, everything else → `'unknown'`
- Export `mapBigQueryType(bqType: string): string`

**`src/connectors/bigquery/index.ts`** — `BigQueryConnector` class implementing `WarehouseConnector`:
- Constructor takes `BigQueryConfig`, creates a `BigQuery` client instance using the parsed service account key as credentials and the projectId
- `testConnection()` — run `SELECT 1` via `bigquery.query()`, measure latency with `performance.now()`, return `{ success: true, latencyMs }` or `{ success: false, error: message, latencyMs }`. Catch errors and return user-friendly messages (auth failure, network error, project not found).
- `executeQuery(sql, options?)` — run the query via `bigquery.query({ query: sql, maxResults: options.maxRows ?? 10000, location })`. Measure duration. Extract column metadata from the job's schema. Map BQ types to normalized types using the type-map. Return `QueryResult` with columns, rows, rowCount, bytesProcessed (from `job.metadata.statistics.totalBytesProcessed`), durationMs.
- `getQuerySchema(sql)` — run a dry-run query (`bigquery.createQueryJob({ query: sql, dryRun: true })`), extract column schema from the job metadata, return `ColumnSchema[]`. This is free and doesn't scan data.

**`src/connectors/factory.ts`** — Factory function:
- `createConnector(type: ConnectionType, config: Record<string, unknown>): WarehouseConnector`
- Switch on `type`: `'bigquery'` → validate config with `validateBigQueryConfig`, return `new BigQueryConnector(validatedConfig)`
- Throw for unknown types

Verify: Write a unit test with a mock or, if a BQ test project is available, an integration test that creates a connector, tests the connection, and runs `SELECT 1 AS test_col`.

**Why:** The connector is the core integration point — test connection and query preview both depend on it.

---

### 7. Implement connection server functions

**Files:** `src/functions/connections.functions.ts` (create)
**Depends on:** Tasks 4, 5, 6

Create server functions using `createServerFn` from `@tanstack/react-start`:

**`listConnections`** — `createServerFn({ method: 'GET' })`
- Call `getAllConnections()` from the DB query helpers
- Return the array (strip `config.serviceAccountKey` from the response — return a redacted version like `{ ...config, serviceAccountKey: '***' }` for list views)

**`getConnection`** — `createServerFn({ method: 'GET' })`
- Accept `{ id: string }` input
- Call `getConnectionById(id)`
- If not found, throw a 404 error
- Return the connection (redact service account key for the response — the full key is only used server-side)

**`createConnection`** — `createServerFn({ method: 'POST' })`
- Accept `{ name: string, type: 'bigquery', config: { projectId, serviceAccountKey, defaultDataset?, location? } }`
- Validate input with Zod (reuse `BigQueryConfigSchema` for the config portion)
- Call `insertConnection({ name, type, config })`
- Return the created connection (with redacted key)

**`testConnection`** — `createServerFn({ method: 'POST' })`
- Accept `{ type: 'bigquery', config: { projectId, serviceAccountKey, defaultDataset?, location? } }`
- This tests _before_ saving — uses the raw config from the form, not a stored connection
- Call `createConnector(type, config)` then `connector.testConnection()`
- Return the `TestResult`

**`previewQuery`** — `createServerFn({ method: 'POST' })`
- Accept `{ connectionId: string, sql: string }`
- Load the connection from DB via `getConnectionById(connectionId)`
- Create a connector via `createConnector(connection.type, connection.config)`
- Call `connector.executeQuery(sql, { maxRows: 100 })` wrapped in a try/catch
- On success: return `QueryPreview` with columns, rows, rowCount, durationMs, bytesProcessed
- On error: return `QueryPreview` with `error` field containing the error message (don't throw — the UI needs to display the error inline)

Verify: Use a REST client or write a test that calls each server function. Confirm `createConnection` persists to SQLite, `testConnection` reaches BQ (or returns a clear error), `previewQuery` returns results.

**Why:** These server functions are the bridge between the UI and the database/connector layers.

---

### 8. Build the connections list page

**Files:** `src/routes/connections/index.tsx` (create), `src/routes/__root.tsx` (modify)
**Depends on:** Tasks 5, 7

**`src/routes/__root.tsx`** (modify) — Add navigation:
- Add a sidebar or top nav with links: Dashboard (`/`), Connections (`/connections`)
- Use `<Link>` from `@tanstack/react-router`
- Highlight the active route

**`src/routes/connections/index.tsx`** — Connections list page:
- Route loader calls `listConnections` server function to prefetch data on the server
- Render a page with heading "Connections" and a "New Connection" button (links to `/connections/new`)
- If no connections exist, show an empty state: "No connections yet. Add your first warehouse connection."
- If connections exist, render a list/table with columns: Name, Type, Created date
- Each row links to `/connections/$id`
- Use TanStack Query (`useQuery` with key `['connections']`) for client-side data, seeded from the route loader

Verify: Navigate to `/connections` — see empty state. (After task 10, creating a connection should make it appear here.)

**Why:** The list page is the entry point for managing connections and navigating to create/detail views.

---

### 9. Build the new connection form page

**Files:** `src/routes/connections/new.tsx` (create)
**Depends on:** Tasks 7, 8

**`src/routes/connections/new.tsx`** — Create connection form:
- Page heading: "New Connection"
- Form fields:
  - **Name** — text input, required
  - **Type** — select/dropdown, only option is "BigQuery" for now (pre-selected)
  - **Project ID** — text input, required
  - **Service Account Key** — textarea for pasting the JSON key file contents, required. Monospace font.
  - **Default Dataset** — text input, optional, with helper text "Optional. Used for unqualified table names."
  - **Location** — text input, optional, default placeholder "US"
- **"Test Connection" button** — calls the `testConnection` server function with the current form values (not yet saved). Shows a loading spinner while testing. On success: green checkmark + "Connected (245ms)". On failure: red X + error message from the `TestResult`.
- **"Save Connection" button** — disabled until form is valid. Calls `createConnection` server function. On success: redirect to `/connections/$id` using `useNavigate`. On error: show error message.
- Use `useMutation` from TanStack Query for both test and save operations. Invalidate `['connections']` query key on successful save.
- Form state managed with React `useState` (controlled inputs).

Verify: Fill in the form with valid BQ credentials, click Test — see success. Click Save — redirected to detail page. Fill in bad credentials, click Test — see error message.

**Why:** This is the primary creation flow for adding a warehouse connection.

---

### 10. Build the connection detail page with query preview

**Files:** `src/routes/connections/$id.tsx` (create), `src/components/results-table.tsx` (create)
**Depends on:** Tasks 7, 9

**`src/routes/connections/$id.tsx`** — Connection detail page:
- Route loader: call `getConnection({ id })` server function, prefetch on server
- If connection not found, show a 404 message
- **Connection info section:**
  - Display: name, type, project ID, default dataset (if set), created date
  - Do NOT display the service account key (it's redacted in the server function response)
- **Query Preview section:**
  - Heading: "Query Preview"
  - A `<textarea>` with monospace font for SQL input, placeholder: "SELECT * FROM your_dataset.your_table LIMIT 10"
  - **"Run Preview" button** — calls `previewQuery` server function with `{ connectionId: id, sql }`. Disabled when SQL textarea is empty. Shows loading spinner while running.
  - On success: render the `<ResultsTable>` component (see below) + metadata line: "{rowCount} rows, {durationMs}ms, {bytesProcessed formatted} scanned"
  - On error: show error message in a red/warning box below the textarea (e.g., "Syntax error in SQL query at position 42...")
  - Use `useMutation` for the preview call (it's a POST, not idempotent)

**`src/components/results-table.tsx`** — Reusable results table component:
- Props: `{ columns: ColumnSchema[], rows: Record<string, unknown>[] }`
- Render an HTML `<table>` with:
  - Header row: column names from `columns` array, with the normalized type shown as a subtle badge or tooltip (e.g., "email (string)")
  - Body rows: one row per entry in `rows`, cells rendered as `String(value)` with null shown as a dimmed "null"
  - Horizontal scroll if many columns
  - Basic styling: alternating row colors, borders, monospace for values

**Bytes formatting helper:** Create a small utility (inline or in `src/lib/format.ts`) that formats bytes: `340` → "340 B", `1024` → "1.0 KB", `1048576` → "1.0 MB", `1073741824` → "1.0 GB".

Verify: Navigate to a saved connection's detail page. Paste a valid SQL query, click Run Preview — see results table with column headers, rows, and metadata. Paste invalid SQL — see error message. Confirm preview is capped at 100 rows (even if the query would return more).

**Why:** This completes the core user flow — the user can now connect to BQ, save the connection, and interactively query their data.

---

### 11. Add basic layout styling and navigation polish

**Files:** `src/routes/__root.tsx` (modify), `src/styles/global.css` (create or modify existing CSS entry point)
**Depends on:** Tasks 8, 9, 10

This task is about making the app minimally usable — not pixel-perfect, but navigable and readable:

- **Root layout** — sidebar with nav links (Dashboard, Connections). App title "SQLSend" at the top. Main content area with `<Outlet />`. Basic responsive layout (sidebar collapses on small screens or just stacks).
- **Global styles** — set a base font (system font stack), reset margins/padding, basic color scheme (light background, dark text). Style the `<table>` element globally for the results table. Style form inputs, buttons, textareas consistently.
- **Error boundaries** — add a `<ErrorBoundary>` in the root layout that catches rendering errors and shows a "Something went wrong" message with a retry button, rather than a blank screen.
- **Loading states** — ensure route transitions show some loading indicator (TanStack Router's `pendingComponent` on the root route).

Verify: Navigate through all pages — login, connections list, new connection, connection detail. Confirm the layout is consistent, navigation works, and there are no unstyled elements.

**Why:** A usable layout ties the individual pages together into a coherent app experience.

---

### 12. Handle auto-generated admin password (no env var set)

**Files:** `src/db/schema.ts` (modify), `src/db/queries/settings.ts` (create), `src/functions/auth.functions.ts` (modify)
**Depends on:** Tasks 2, 5

**`src/db/schema.ts`** (modify) — Add a `settings` table:
- `key` — text, primary key
- `value` — text, not null

Generate a new migration for this table.

**`src/db/queries/settings.ts`** — Query helpers:
- `getSetting(key: string): string | null`
- `setSetting(key: string, value: string): void`

**`src/functions/auth.functions.ts`** (modify) — Update the `login` function:
- If `SQLSEND_ADMIN_PASSWORD` env var is set, use it
- If not set, check `getSetting('admin_password')`. If that's also null, generate a random password (`crypto.randomBytes(16).toString('hex')`), store it via `setSetting('admin_password', generated)`, and log it to stdout: `"Generated admin password: <password>. Set SQLSEND_ADMIN_PASSWORD to use your own."`
- Compare the submitted password against whichever source is active

Verify: Start the app without `SQLSEND_ADMIN_PASSWORD` set. Check stdout for the generated password. Log in with it. Restart the app — same password works (persisted in SQLite).

**Why:** The architecture spec calls for auto-generated password on first run (Argo CD pattern), so the app works out of the box without env var configuration.

---

## Verification

After all tasks are complete, run through this end-to-end checklist:

1. **Auth flow:** Start the app fresh. Confirm redirect to `/login`. Log in with the admin password (env var or auto-generated). Confirm session persists across page refreshes. Log out and confirm redirect back to login.

2. **Create connection:** Navigate to `/connections/new`. Fill in a BigQuery connection with valid service account credentials. Click "Test Connection" — confirm success indicator with latency. Click "Save" — confirm redirect to detail page.

3. **Connections list:** Navigate to `/connections` — confirm the saved connection appears in the list.

4. **Query preview:** On the connection detail page, paste a valid SQL query (e.g., `SELECT * FROM your_dataset.your_table LIMIT 5`). Click "Run Preview". Confirm:
   - Results table shows column headers with types
   - Rows are displayed correctly
   - Metadata shows row count, duration, and bytes scanned (formatted)
   - Preview is capped at 100 rows

5. **Error handling:** Paste invalid SQL — confirm a clear error message is shown (not a stack trace). Test with bad credentials on the new connection form — confirm the test connection shows a meaningful error.

6. **Soft delete:** (If a delete button is wired up, or via direct DB manipulation) Soft-delete a connection and confirm it no longer appears in the list.

7. **Edge cases:**
   - Empty connections list shows the empty state
   - Navigating to a non-existent connection ID shows a 404
   - Submitting the form with missing required fields shows validation errors
   - Very wide query results (many columns) scroll horizontally
