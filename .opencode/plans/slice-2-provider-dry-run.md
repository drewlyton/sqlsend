# Slice 2: Provider + Dry Run — Implementation Plan

## Overview

This plan implements the ability to add send providers (Knock, Postmark, Loops), create jobs that pair a SQL query with a provider template, and validate the job via dry-run (checking that query columns satisfy template variables). It spans database schema additions, a new `SendProvider` abstraction, job engine dry-run logic, and four new UI pages (provider list, new provider, job builder, job detail).

## Tasks

### 1. Add `providers` and `jobs` tables to Drizzle schema
**Files:** `src/db/schema.ts` (modify)
**Depends on:** None

Add two new table definitions to the existing schema file, following the same patterns as the `connections` table:

**`providers` table:**
- `id` — text PK (crypto.randomUUID())
- `name` — text, not null
- `type` — text, not null (will hold `'knock' | 'postmark' | 'loops'`)
- `config` — text, not null (JSON-stringified config object — same pattern as connections)
- `createdAt` — integer timestamp_ms, not null, default `new Date()`
- `updatedAt` — integer timestamp_ms, not null, default `new Date()`
- `deletedAt` — integer timestamp_ms, nullable (soft delete)

**`jobs` table:**
- `id` — text PK (crypto.randomUUID())
- `name` — text, not null
- `connectionId` — text, not null (FK reference to connections.id)
- `providerId` — text, not null (FK reference to providers.id)
- `sql` — text, not null
- `templateId` — text, not null
- `columnMapping` — text, not null (JSON-stringified `Record<string, string>` mapping queryColumn → templateVariable)
- `requiredVariables` — text, not null (JSON-stringified `string[]` — the declared template variable names)
- `schedule` — text, nullable (cron expression or null for manual-only)
- `enabled` — integer (boolean), not null, default 1
- `maxRetries` — integer, not null, default 3
- `maxRows` — integer, not null, default 10000
- `timeoutSeconds` — integer, not null, default 300
- `lastDryRunResult` — text, nullable (JSON-stringified `DryRunResult` — cached most recent dry-run)
- `createdAt` — integer timestamp_ms, not null, default `new Date()`
- `updatedAt` — integer timestamp_ms, not null, default `new Date()`
- `deletedAt` — integer timestamp_ms, nullable

Export `ProviderSelect`, `ProviderInsert`, `JobSelect`, `JobInsert` inferred types.

After modifying schema.ts, run `npx drizzle-kit generate` to produce the migration SQL file (e.g., `0001_providers_jobs.sql`) in `src/db/migrations/`.

**Why:** All subsequent tasks depend on these tables existing — they store provider configs and job definitions.

---

### 2. Create provider query helpers
**Files:** `src/db/queries/providers.ts` (create)
**Depends on:** Task 1

Create a new file following the exact factory pattern from `src/db/queries/connections.ts`:

Define domain types:
- `Provider` — parsed domain type with `config: Record<string, unknown>`, dates as `Date`, etc.
- `ProviderInsertInput` — `{ name, type, config }`

Implement `createProviderQueries(database: DB)` returning:
- `insertProvider(input: ProviderInsertInput): Provider` — generates UUID, JSON-stringifies config, returns created row
- `getProviderById(id: string): Provider | null` — filters out soft-deleted
- `getAllProviders(): Provider[]` — non-deleted, ordered by createdAt desc
- `updateProvider(id: string, input: Partial<ProviderInsertInput>): Provider` — bumps updatedAt
- `deleteProvider(id: string): void` — soft-delete

Include a `toProvider(row)` helper to parse the JSON config column, same as `toConnection`.

Export pre-bound default instances using the app `db` import.

**Why:** Server functions for provider CRUD need these query helpers.

---

### 3. Create job query helpers
**Files:** `src/db/queries/jobs.ts` (create)
**Depends on:** Task 1

Same factory pattern. Define domain types:
- `Job` — parsed domain type. `columnMapping` as `Record<string, string>`, `requiredVariables` as `string[]`, `lastDryRunResult` as `DryRunResult | null` (import the type from the engine module created in Task 7). For now, type it as `Record<string, unknown> | null` to avoid circular deps — the engine task will define the canonical type.
- `JobInsertInput` — `{ name, connectionId, providerId, sql, templateId, columnMapping, requiredVariables, schedule?, maxRetries?, maxRows?, timeoutSeconds? }`

Implement `createJobQueries(database: DB)` returning:
- `insertJob(input: JobInsertInput): Job` — generates UUID, JSON-stringifies columnMapping/requiredVariables, returns created row
- `getJobById(id: string): Job | null` — filters out soft-deleted, parses JSON fields
- `getAllJobs(): Job[]` — non-deleted, ordered by createdAt desc
- `updateJob(id: string, updates: object): Job` — for updating lastDryRunResult, enabled, etc. Bumps updatedAt.

The `toJob(row)` helper should `JSON.parse` the `columnMapping`, `requiredVariables`, and `lastDryRunResult` fields.

Export pre-bound default instances.

**Why:** The job builder page and dry-run engine need to persist and retrieve job definitions.

---

### 4. Write unit tests for provider and job query helpers
**Files:** `src/db/queries/providers.test.ts` (create), `src/db/queries/jobs.test.ts` (create)
**Depends on:** Tasks 2, 3

Follow the exact pattern from `src/db/queries/connections.test.ts`:
- `createTestDb()` creates an in-memory SQLite database and manually runs `CREATE TABLE` statements for `providers` (and for jobs tests, also `connections` since jobs reference connectionId, and `providers`)
- Use `beforeEach` to get a fresh DB per test

**Provider tests:**
- Insert and retrieve by ID
- Return null for nonexistent ID
- List all providers
- Soft-delete hides from get/list
- Update persists changes

**Job tests:**
- Insert a job (first insert a connection and provider for the FK values) and retrieve by ID
- Verify JSON fields (columnMapping, requiredVariables) round-trip correctly
- List all jobs
- Update lastDryRunResult and verify it persists
- Soft-delete hides from get/list

**Why:** Validates the data layer works correctly before building on top of it.

---

### 5. Define SendProvider interface and types
**Files:** `src/providers/types.ts` (create)
**Depends on:** None

Create the types module for send providers:

```
ProviderType = 'knock' | 'postmark' | 'loops'

interface SendProvider {
  testConnection(): Promise<TestResult>
  getTemplateVariables(templateId: string): Promise<TemplateVariable[] | null>
  send(params: SendParams): Promise<SendResult>
  sendBatch(params: SendParams[]): Promise<SendResult[]>
}

type TemplateVariable = { name: string; required: boolean; type?: 'string' | 'number' | 'boolean' }

type SendParams = { templateId: string; recipient: Recipient; variables: Record<string, unknown> }
type Recipient = { id?: string; email: string; name?: string }
type SendResult = { success: boolean; recipientId: string; providerMessageId?: string; error?: string }
```

Re-use `TestResult` from `src/connectors/types.ts` (import it) since it has the same shape (`{ success, error?, latencyMs }`).

**Why:** Establishes the contract that all provider implementations must satisfy, enabling the factory and dry-run logic.

---

### 6. Implement KnockProvider
**Files:** `src/providers/knock/index.ts` (create), `src/providers/knock/config.ts` (create)
**Depends on:** Task 5

**Config (`config.ts`):**
- Define `KnockConfig = { apiKey: string }` type
- Define `KnockConfigSchema` using Zod: `{ apiKey: z.string().min(1) }`
- Export `validateKnockConfig(config: unknown): KnockConfig`

**Provider (`index.ts`):**
- Install `@knocklabs/node` dependency first
- `class KnockProvider implements SendProvider`
- Constructor takes `KnockConfig`, instantiates the Knock client with the API key
- `testConnection()`: Call a lightweight Knock API endpoint (e.g., list workflows with limit 1, or get the current user). Wrap in try/catch, measure latency, return `TestResult`.
- `getTemplateVariables(templateId)`: Attempt to fetch workflow details from Knock API. If the API returns variable/schema info, map to `TemplateVariable[]`. If the Knock API doesn't expose this (likely), return `null`. Document this clearly.
- `send()` and `sendBatch()`: Implement basic Knock workflow trigger. `send` triggers a single workflow run. `sendBatch` iterates (Knock may have batch API). These are needed for Slice 3 but can be basic implementations now.

**Why:** Knock is the primary provider for this slice. The test connection and template variable features are needed for the provider form and job builder.

---

### 7. Implement stub providers for Postmark and Loops
**Files:** `src/providers/postmark/index.ts` (create), `src/providers/postmark/config.ts` (create), `src/providers/loops/index.ts` (create), `src/providers/loops/config.ts` (create)
**Depends on:** Task 5

For each provider, create minimal implementations:

**Postmark config:** `PostmarkConfig = { serverToken: string }`, Zod schema, validate function.
**Loops config:** `LoopsConfig = { apiKey: string }`, Zod schema, validate function.

**Postmark provider:**
- `testConnection()`: Make a GET request to `https://api.postmarkapp.com/server` with the `X-Postmark-Server-Token` header. Return success/failure. (Use `fetch` — no SDK needed yet, or install `postmark` package.)
- `getTemplateVariables()`: Return `null` (stub)
- `send()` / `sendBatch()`: Throw "Not implemented" error

**Loops provider:**
- `testConnection()`: Make a GET request to Loops API key validation endpoint. Return success/failure.
- `getTemplateVariables()`: Return `null` (stub)
- `send()` / `sendBatch()`: Throw "Not implemented" error

**Why:** The provider form needs to support all three types for creation and test connection, even though only Knock is fully implemented.

---

### 8. Create provider factory
**Files:** `src/providers/factory.ts` (create)
**Depends on:** Tasks 6, 7

Create `createSendProvider(type: ProviderType, config: Record<string, unknown>): SendProvider` that:
- Switches on type
- Validates config with the appropriate Zod schema (KnockConfigSchema, PostmarkConfigSchema, LoopsConfigSchema)
- Returns the constructed provider instance
- Throws descriptive error for unknown types

Also export a `getProviderConfigFields(type: ProviderType)` helper that returns metadata about what fields each provider type needs, for the dynamic form:
```
[{ key: 'apiKey', label: 'API Key', type: 'password', required: true }]
```
This drives the dynamic form rendering in the UI.

**Why:** The server functions and dry-run engine need a single entry point to instantiate any provider type.

---

### 9. Write unit tests for providers
**Files:** `src/providers/knock/knock.test.ts` (create), `src/providers/factory.test.ts` (create)
**Depends on:** Tasks 6, 7, 8

**Factory tests:**
- Calling `createSendProvider('knock', { apiKey: 'test' })` returns a KnockProvider instance
- Calling `createSendProvider('postmark', { serverToken: 'test' })` returns a PostmarkProvider instance
- Calling `createSendProvider('loops', { apiKey: 'test' })` returns a LoopsProvider instance
- Invalid config throws validation error
- Unknown type throws error

**Config validation tests (can be in factory test or separate):**
- KnockConfigSchema rejects empty apiKey
- PostmarkConfigSchema rejects empty serverToken
- LoopsConfigSchema rejects empty apiKey

Note: Don't test actual API calls — those require real credentials. The testConnection tests would need mocking, which can be deferred to integration tests.

**Why:** Validates the factory routing and config validation without needing real API keys.

---

### 10. Implement dry-run engine
**Files:** `src/engine/dry-run.ts` (create), `src/engine/types.ts` (create)
**Depends on:** Tasks 3, 5, 8

**Types (`types.ts`):**
```
type DryRunResult = {
  valid: boolean
  queryColumns: ColumnSchema[]       // from connectors/types
  requiredVariables: TemplateVariable[] // from providers/types
  missingVariables: string[]
  unmappedColumns: string[]
  sampleRows: Record<string, unknown>[]
  rowCount: number
  error?: string
}
```

**Dry-run logic (`dry-run.ts`):**

`async function dryRun(jobId: string): Promise<DryRunResult>`

Steps:
1. Load job from DB via `getJobById(jobId)`. If not found, return error result.
2. Load connection from DB via `getConnectionById(job.connectionId)`. If not found, return error result.
3. Load provider from DB via `getProviderById(job.providerId)`. If not found, return error result.
4. Create warehouse connector via `createConnector(connection.type, connection.config, isDevMode)`.
5. Call `connector.getQuerySchema(job.sql)` — this is the free BQ dry-run. Wrap in try/catch. On error, return error result.
6. Get the query column names from the schema result.
7. Get the required variables from `job.requiredVariables` (stored on the job).
8. Apply column mapping: for each required variable, check if there's a mapped column in `job.columnMapping` AND that mapped column exists in the query schema.
9. Compute `missingVariables`: required variables where the mapped column doesn't exist in query columns (or no mapping exists).
10. Compute `unmappedColumns`: query columns that aren't mapped to any template variable.
11. Execute query with `LIMIT 5` to get sample rows: `connector.executeQuery(job.sql + ' LIMIT 5', { maxRows: 5 })`. Wrap in try/catch — if this fails, still return the schema validation result but with empty sampleRows and note the error.
12. Build and return `DryRunResult` with `valid = missingVariables.length === 0 && !error`.
13. Persist the result: call `updateJob(jobId, { lastDryRunResult: result })`.

Also export a pure validation function `validateMapping(queryColumns, requiredVariables, columnMapping)` that returns `{ missingVariables, unmappedColumns }` — this is useful for unit testing without DB/connector dependencies.

**Why:** The dry-run is the core validation mechanism that ensures a job's SQL output matches its template's requirements before any sends happen.

---

### 11. Write unit tests for dry-run validation logic
**Files:** `src/engine/dry-run.test.ts` (create)
**Depends on:** Task 10

Test the pure `validateMapping` function (no DB or connector needed):

- All variables mapped to existing columns → `valid: true`, empty missingVariables
- Variable mapped to a column that doesn't exist in query → appears in missingVariables
- Variable with no mapping at all → appears in missingVariables
- Query column not mapped to any variable → appears in unmappedColumns
- Empty required variables → always valid
- Empty query columns with non-empty required variables → all variables missing

**Why:** Validates the core matching logic that determines whether a job is ready to send.

---

### 12. Create provider server functions
**Files:** `src/functions/providers.functions.ts` (create)
**Depends on:** Tasks 2, 8

Follow the pattern from `src/functions/connections.functions.ts`:

Define serializable response types:
- `RedactedProvider` — same as Provider but with config values redacted (mask apiKey, serverToken, etc.)

Define Zod validation schemas:
- `CreateProviderSchema` — `{ name: string, type: 'knock' | 'postmark' | 'loops', config: object }`
- `TestProviderSchema` — `{ type: 'knock' | 'postmark' | 'loops', config: object }`

Implement server functions:
- `listProviders` — GET, returns `RedactedProvider[]` via `getAllProviders()`
- `getProvider` — GET, takes `{ id }`, returns `RedactedProvider`
- `createProviderFn` — POST, validates input, calls `insertProvider()`, returns `RedactedProvider`
- `testProviderFn` — POST, validates input, creates provider via factory, calls `provider.testConnection()`, returns `TestResult`

Include a `redactProvider(provider)` helper that masks sensitive config fields (apiKey → '***', serverToken → '***').

**Why:** The provider UI pages need these server functions for CRUD and test connection.

---

### 13. Create job server functions
**Files:** `src/functions/jobs.functions.ts` (create)
**Depends on:** Tasks 3, 8, 10

Define Zod schemas:
- `CreateJobSchema` — `{ name, connectionId, providerId, sql, templateId, columnMapping, requiredVariables, schedule? }`
- `GetTemplateVariablesSchema` — `{ providerId, templateId }`

Implement server functions:
- `listJobs` — GET, returns all jobs (with parsed JSON fields)
- `getJob` — GET, takes `{ id }`, returns job with lastDryRunResult
- `createJobFn` — POST, validates input, calls `insertJob()`, then calls `dryRun(job.id)`, returns `{ job, dryRunResult }`
- `runDryRunFn` — POST, takes `{ jobId }`, calls `dryRun(jobId)`, returns `DryRunResult`
- `getTemplateVariablesFn` — POST, takes `{ providerId, templateId }`, loads provider from DB, creates via factory, calls `provider.getTemplateVariables(templateId)`, returns `TemplateVariable[] | null`

Note: `previewQuery` already exists in `connections.functions.ts` and can be reused by the job builder page directly.

**Why:** The job builder and job detail pages need these server functions.

---

### 14. Add "Providers" and "Jobs" nav links to sidebar
**Files:** `src/routes/__root.tsx` (modify)
**Depends on:** None

In the `<nav>` element inside `RootComponent`, add two new `<Link>` elements after the "Connections" link:
- `<Link to="/providers">Providers</Link>` — same className/activeProps pattern as existing links
- `<Link to="/jobs">Jobs</Link>` — same pattern

**Why:** Users need to navigate to the new provider and job pages from the sidebar.

---

### 15. Create providers list page
**Files:** `src/routes/providers/index.tsx` (create)
**Depends on:** Tasks 12, 14

Follow the exact pattern from `src/routes/connections/index.tsx`:
- `createFileRoute('/providers/')` with loader that calls `ensureQueryData` for `['providers']` query key
- Component renders a table of providers: Name, Type, Created date
- Each row links to `/providers/$id`
- "New Provider" button links to `/providers/new`
- Empty state when no providers exist

**Why:** Users need to see their existing providers and navigate to create new ones.

---

### 16. Create new provider form page
**Files:** `src/routes/providers/new.tsx` (create), `src/components/provider-form.tsx` (create)
**Depends on:** Tasks 12, 8

**Provider form component (`provider-form.tsx`):**
- Props: `onSubmit`, `isSaving`, `saveError`
- State: `name`, `type` (dropdown: Knock/Postmark/Loops), dynamic config fields
- When `type` changes, render the appropriate config fields using `getProviderConfigFields(type)` from the factory. For Knock: API Key field. For Postmark: Server Token field. For Loops: API Key field.
- "Test Connection" button: calls `testProviderFn` with current type + config. Shows success (with latency) or error, same pattern as `ConnectionForm`.
- "Save Provider" button: calls `onSubmit` with `{ name, type, config }`

**New provider page (`providers/new.tsx`):**
- `createFileRoute('/providers/new')`
- Uses `useMutation` to call `createProviderFn`
- On success, invalidates `['providers']` query and navigates to `/providers/$id`
- Renders `<ProviderForm>` with appropriate props

**Why:** Users need a form to add new send providers with type-specific configuration and connection testing.

---

### 17. Create provider detail page
**Files:** `src/routes/providers/$id.tsx` (create)
**Depends on:** Task 12

Follow the pattern from `src/routes/connections/$id.tsx`:
- `createFileRoute('/providers/$id')` with loader
- Display provider name, type, config (redacted), created date
- No edit functionality needed for this slice (can be added later)

**Why:** Users need to view provider details after creation.

---

### 18. Create job builder page — connection + SQL section
**Files:** `src/routes/jobs/new.tsx` (create)
**Depends on:** Tasks 12, 13

This is the largest UI task. Build it incrementally. Start with the page skeleton and the first section.

**Page structure:**
- `createFileRoute('/jobs/new')`
- Multi-section form with local state for all fields
- Sections rendered vertically: Connection + SQL → Provider + Template → Required Variables → Column Mapping → Schedule → Submit

**Connection + SQL section:**
- Job name text input
- Connection dropdown: fetch connections via `listConnections`, render as `<select>` with connection names
- SQL textarea (same styling as connection detail page)
- "Preview" button: calls existing `previewQuery` server function with selected connectionId + SQL
- Renders `<ResultsTable>` with preview results (reuse existing component)
- Store the preview result's `columns` in state — needed for column mapping section

**Why:** The first section of the job builder lets users define what data to query.

---

### 19. Create job builder page — provider + template + variables section
**Files:** `src/routes/jobs/new.tsx` (modify)
**Depends on:** Task 18

Add the remaining form sections to the job builder:

**Provider + Template section:**
- Provider dropdown: fetch providers via `listProviders`, render as `<select>`
- Template ID text input
- When both provider and templateId are filled, call `getTemplateVariablesFn` to attempt auto-fetching variables
- If it returns variables, pre-populate the required variables list
- If it returns `null`, show a message: "Could not auto-detect variables. Enter them manually below."

**Required Variables section:**
- Editable list of variable names (strings)
- Each row: text input for variable name + remove button
- "Add Variable" button to append a new empty row
- Pre-populated from `getTemplateVariablesFn` result if available, but always editable

**Column Mapping section:**
- Only visible after both preview columns and required variables exist
- Renders a table: Variable Name | Mapped Column (dropdown)
- Each required variable gets a row with a `<select>` of available query columns (from preview result)
- Auto-suggest: if a variable name exactly matches a column name (case-insensitive), pre-select it
- Unmapped columns shown as informational note below the table

**Schedule section:**
- Text input for cron expression, with placeholder "e.g., 0 9 * * MON"
- Helper text: "Leave blank for manual-only execution"

**Submit:**
- "Create Job" button calls `createJobFn` with all form data
- On success, navigate to `/jobs/$id`
- Show dry-run result inline after creation (the server function returns it)

**Why:** Completes the job builder with all the sections needed to define a complete job configuration.

---

### 20. Create jobs list page
**Files:** `src/routes/jobs/index.tsx` (create)
**Depends on:** Task 13

Follow the pattern from `src/routes/connections/index.tsx`:
- `createFileRoute('/jobs/')` with loader
- Table columns: Name, Connection (name), Provider (name), Schedule, Last Dry Run (valid/invalid/none), Created
- Each row links to `/jobs/$id`
- "New Job" button links to `/jobs/new`
- Empty state

For displaying connection/provider names, the `listJobs` server function should either join the data or the page can fetch connections and providers lists separately and look up names client-side.

**Why:** Users need to see all their jobs and their validation status at a glance.

---

### 21. Create job detail page
**Files:** `src/routes/jobs/$id.tsx` (create)
**Depends on:** Tasks 13, 10

Follow the pattern from `src/routes/connections/$id.tsx`:
- `createFileRoute('/jobs/$id')` with loader
- Display all job config: name, connection, provider, SQL, template ID, column mapping table, required variables, schedule
- Display last dry-run result prominently:
  - Green banner: "All variables mapped. Ready to send." (when `valid: true`)
  - Red banner: "Missing variables: `var1`, `var2`" (when missingVariables is non-empty)
  - Yellow informational: "Unmapped columns: `col1`, `col2`" (when unmappedColumns is non-empty)
- Show sample rows from dry-run in a `<ResultsTable>`
- "Re-run Dry Run" button that calls `runDryRunFn` and refreshes the result
- If dry-run had an error, show it in a red error box

**Why:** Users need to see the full job configuration and its validation status, and be able to re-validate.

---

### 22. Create DryRunBanner component
**Files:** `src/components/dry-run-banner.tsx` (create)
**Depends on:** Task 10 (for types)

Extract the dry-run result display into a reusable component since it's used in both the job builder (after creation) and the job detail page:

Props: `result: DryRunResult | null`

Rendering:
- If `null`: gray "No dry-run results yet"
- If `result.error`: red border box with error message
- If `result.valid`: green border box — "All variables mapped. Ready to send." + show `result.rowCount` sample rows info
- If `!result.valid` and `missingVariables.length > 0`: red border box listing missing variables
- If `unmappedColumns.length > 0`: yellow/amber informational note listing unmapped columns (shown alongside green or red)

**Why:** Avoids duplicating the dry-run result rendering logic across the job builder and job detail pages.

---

### 23. Integration test: full provider + job + dry-run flow
**Files:** `src/engine/dry-run.integration.test.ts` (create)
**Depends on:** Tasks 4, 9, 10, 11

This test validates the full flow using in-memory SQLite (no real API calls):

**Setup:**
- Create in-memory DB with all tables (connections, providers, jobs, settings)
- Insert a test connection
- Insert a test provider

**Test: valid job dry-run:**
- Create a mock/stub warehouse connector that returns known columns from `getQuerySchema` and known rows from `executeQuery`
- Insert a job where columnMapping maps all required variables to columns that exist
- Run `dryRun(jobId)` (will need to inject the mock connector — either via dependency injection on the dryRun function or by mocking the factory)
- Assert: `valid: true`, `missingVariables: []`, `sampleRows` populated

**Test: invalid job — missing variable:**
- Insert a job where a required variable has no mapping or maps to a column not in the query
- Run `dryRun(jobId)`
- Assert: `valid: false`, `missingVariables` contains the unmapped variable name

**Test: unmapped columns (informational):**
- Insert a job where query returns extra columns not mapped to any variable
- Run `dryRun(jobId)`
- Assert: `unmappedColumns` contains the extra column names, but `valid` can still be `true` if all required variables are satisfied

**Design decision:** The `dryRun` function should accept an optional connector override parameter (or use a factory function that can be swapped in tests) to avoid needing real BigQuery credentials. Pseudocode: `dryRun(jobId, { connectorFactory? })`.

**Why:** Validates the end-to-end flow from job creation through dry-run validation without requiring external services.

---

## Verification

After all tasks are complete, verify the implementation:

1. **Run unit tests:** `npm run test` — all new test files should pass (provider queries, job queries, factory, dry-run validation, integration)

2. **Manual smoke test — provider flow:**
   - Navigate to `/providers/new`
   - Select "Knock", enter a name and API key
   - Click "Test Connection" — should show success or clear error
   - Click "Save Provider" — should redirect to `/providers/{id}`
   - Navigate to `/providers` — provider should appear in list

3. **Manual smoke test — job flow:**
   - Navigate to `/jobs/new`
   - Select a connection, paste valid SQL, click "Preview" — results table should render
   - Select a provider, enter a template ID
   - Add required variables manually (or auto-detected if Knock supports it)
   - Map columns to variables — auto-suggest should pre-fill exact name matches
   - Click "Create Job" — should show dry-run result
   - Navigate to `/jobs/{id}` — should show full config + dry-run banner

4. **Dry-run validation cases:**
   - Create a job where all variables map correctly → green "Ready to send"
   - Create a job where a variable maps to a column not in the query → red "Missing variables"
   - Create a job with extra query columns → yellow "Unmapped columns" informational

5. **TypeScript:** `npx tsc --noEmit` should pass with no type errors

6. **Navigation:** Sidebar should show Providers and Jobs links, both functional
