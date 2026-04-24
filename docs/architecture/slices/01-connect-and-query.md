# Slice 1: Connect + Query

## Goal

A user can add a BigQuery connection, paste a SQL query, and see the results in the UI.

## Components involved

| Component | Interface subset used |
|-----------|----------------------|
| [App Shell](../components/app-shell.md) | `/connections/new`, `/connections/:id`, `createConnection`, `testConnection`, `previewQuery` |
| [Database](../components/database.md) | `insertConnection`, `getConnectionById`, `getAllConnections` |
| [Warehouse Connectors](../components/warehouse-connectors.md) | `createConnector`, `executeQuery`, `testConnection` |

## Flow

1. User navigates to `/connections/new`
2. User fills in connection form: name, BQ project ID, service account JSON key, optional default dataset
3. User clicks "Test Connection"
4. App Shell calls `testConnection` server function → creates a `BigQueryConnector` via `createConnector('bigquery', config)` → calls `connector.testConnection()` which runs `SELECT 1`
5. UI shows success/failure indicator with latency
6. User clicks "Save Connection"
7. App Shell calls `createConnection` server function → `insertConnection(config)` writes to SQLite
8. User is redirected to `/connections/:id` detail page
9. On the connection detail page, user sees a SQL editor textarea
10. User pastes a SQL query and clicks "Preview"
11. App Shell calls `previewQuery` server function → Job Engine creates connector from stored config → calls `connector.executeQuery(sql, { maxRows: 100 })` → returns `QueryPreview` with columns, sample rows, row count, duration, `bytesProcessed`
12. UI renders a results table showing column headers + sample rows, plus metadata ("47 rows, 1.2s, 340 KB scanned")

## Acceptance criteria

- [ ] Can create a BQ connection with service account JSON key
- [ ] Test connection shows success with latency, or clear error message on failure (bad credentials, wrong project, network)
- [ ] Connection is persisted in SQLite and appears in the connections list
- [ ] Deployment guide documents that `data/` directory contains sensitive credentials
- [ ] Can paste SQL and see query results in a table with column headers
- [ ] Preview is capped at 100 rows regardless of query
- [ ] `bytesProcessed` is displayed as a cost indicator
- [ ] Connection detail page shows a clear error if the query is invalid SQL
- [ ] Login page gates access — unauthenticated users are redirected to `/login`

## Build order

1. **Database schema + migrations** — Define `connections` table in Drizzle schema, run migration. Implement `insertConnection`, `getConnectionById`, `getAllConnections` query helpers.
2. **Auth middleware + login page** — Admin password check middleware on root route. Login page with password form. Session cookie. This gates everything else.
3. **Warehouse Connectors: BQ implementation** — `BigQueryConnector` class with `testConnection` and `executeQuery`. Factory function. Config validation with Zod.
4. **App Shell: connection pages** — `/connections` list page, `/connections/new` form page, `/connections/:id` detail page. Server functions for CRUD + test.
5. **App Shell: query preview** — SQL textarea on connection detail page. `previewQuery` server function. Results table component displaying columns + rows.
6. **Integration test** — End-to-end: create connection → test → save → preview query → see results. Requires a BQ test project or mock.
