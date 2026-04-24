# Slice 2: Provider + Dry Run

## Goal

A user can add a send provider, create a job with SQL + template + column mapping, and dry-run validates that the query returns the columns the template needs.

## Components involved

| Component | Interface subset used |
|-----------|----------------------|
| [App Shell](../components/app-shell.md) | `/providers/new`, `/providers/:id`, `/jobs/new`, `/jobs/:id`, `createProvider`, `testProvider`, `createJob`, `dryRunJob`, `previewQuery` |
| [Database](../components/database.md) | `insertProvider`, `getAllProviders`, `insertJob`, `getJobById` |
| [Warehouse Connectors](../components/warehouse-connectors.md) | `createConnector`, `getQuerySchema`, `executeQuery` |
| [Send Providers](../components/send-providers.md) | `createProvider`, `testConnection`, `getTemplateVariables` |
| [Job Engine](../components/job-engine.md) | `dryRun`, `previewQuery` |

## Flow

### Adding a provider

1. User navigates to `/providers/new`
2. User selects provider type (Knock, Postmark, or Loops)
3. Form dynamically shows provider-specific fields (e.g., Knock: API key; Postmark: server token)
4. User clicks "Test Connection"
5. App Shell calls `testProvider` → creates provider via `createProvider('knock', config)` → calls `provider.testConnection()` which verifies the API key
6. UI shows success/failure with latency
7. User clicks "Save Provider"
8. App Shell calls `createProvider` server function → `insertProvider(config)` writes to SQLite

### Creating a job with dry-run

9. User navigates to `/jobs/new`
10. **Connection + SQL section:** User selects a connection from dropdown, pastes SQL, clicks "Preview"
11. App Shell calls `previewQuery` → executes SQL with `maxRows: 100` → returns columns + sample rows + `bytesProcessed`
12. UI renders results table and column schema. User confirms the query looks right.
13. **Provider + template section:** User selects a provider from dropdown, enters template/workflow ID
14. **Required variables section:** App Shell calls `provider.getTemplateVariables(templateId)` to pre-fill. If it returns `null`, user manually enters variable names. User can always edit the list.
15. **Column mapping section:** UI shows a mapping table — each required variable has a dropdown of query columns. Auto-suggests matches by name (e.g., variable `first_name` auto-maps to column `first_name`).
16. **Schedule section:** User optionally sets a cron schedule or leaves blank for manual-only.
17. User clicks "Create Job"
18. App Shell calls `createJob` → inserts job in DB → automatically runs `dryRun(jobId)`
19. **Dry-run validation:**
    - Job Engine loads the job config
    - Calls `getQuerySchema(sql)` via warehouse connector (BQ dry-run — free, no data scanned)
    - Compares query columns (after column mapping) against declared required variables
    - Executes query with `LIMIT 5` for sample rows
    - Returns `DryRunResult` with `valid`, `missingVariables`, `unmappedColumns`, `sampleRows`
20. UI shows validation result:
    - Green: "All variables mapped. Ready to send."
    - Red: "Missing variables: `trial_end_date`" — shows which template variables have no mapped query column
    - Yellow: "Unmapped columns: `internal_id`" — informational, query columns not used by the template

## Acceptance criteria

- [ ] Can create a Knock, Postmark, or Loops provider with API key
- [ ] Test provider connection shows success or clear error
- [ ] Deployment guide documents credential security for provider configs
- [ ] Job builder page shows connection dropdown, SQL editor, preview, provider dropdown, template ID, variable declaration, column mapping, schedule
- [ ] Preview query shows results table with column headers
- [ ] Column mapping auto-suggests matches by name
- [ ] Creating a job automatically runs dry-run validation
- [ ] Dry-run correctly identifies missing variables (query doesn't return a column mapped to a required template variable)
- [ ] Dry-run correctly identifies unmapped columns (informational)
- [ ] Dry-run uses BQ's free `dryRun` for schema introspection (no bytes scanned cost)
- [ ] Job is persisted in SQLite and appears in the jobs list
- [ ] Job detail page shows the full config + most recent dry-run result

## Build order

1. **Database schema: providers + jobs tables** — Add Drizzle table definitions, migrations. Query helpers for provider and job CRUD.
2. **Send Providers: interface + Knock implementation** — `SendProvider` interface, `KnockProvider` with `testConnection` and `getTemplateVariables`. Factory function. Config validation. (Postmark and Loops can be stubs returning `null` for `getTemplateVariables`.)
3. **Warehouse Connectors: add `getQuerySchema`** — Implement BQ dry-run (`dryRun: true` job option) to return column schema without cost.
4. **Job Engine: dry-run logic** — `dryRun` function: load job → get query schema → get template variables → compare → return `DryRunResult`.
5. **App Shell: provider pages** — `/providers` list, `/providers/new` form (dynamic per type), `/providers/:id` detail. Server functions.
6. **App Shell: job builder page** — `/jobs/new` with all sections (connection + SQL + preview, provider + template, variables, column mapping, schedule). `createJob` server function that saves + runs dry-run.
7. **App Shell: job detail page** — `/jobs/:id` showing config + dry-run result.
8. **Integration test** — Create connection → create provider → create job → dry-run validates correctly (both valid and invalid cases).
