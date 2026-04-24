# Warehouse Connectors

## Purpose

Warehouse Connectors provide a pluggable interface for connecting to and querying data warehouses. Each connector implementation knows how to authenticate, execute SQL, introspect result schemas, and test connectivity for a specific warehouse type. BigQuery is the first (and only v1) implementation. The interface is designed so adding Snowflake, Redshift, or Databricks later means writing a new implementation without touching any other component.

## Responsibilities

- **Define the connector interface** — the contract all warehouse implementations must satisfy
- **BigQuery implementation** — authenticate with service account, execute SQL, return typed results
- **Schema introspection** — return column names and types from a query (used for dry-run validation)
- **Connection testing** — verify credentials and connectivity work before saving
- **Query result formatting** — normalize results into a common shape regardless of warehouse type

## Public interface

### Connector interface

Every warehouse connector implements this interface:

| Method | Signature | Description |
|--------|-----------|-------------|
| `executeQuery` | `(sql: string, options?: QueryOptions) → QueryResult` | Execute SQL, return rows + column schema |
| `getQuerySchema` | `(sql: string) → ColumnSchema[]` | Dry-run the query to get column names/types without fetching rows (cheap validation) |
| `testConnection` | `() → TestResult` | Verify credentials and connectivity |

### Connector factory

| Function | Signature | Description |
|----------|-----------|-------------|
| `createConnector` | `(type: ConnectionType, config: Record<string, unknown>) → WarehouseConnector` | Factory that returns the right connector implementation based on type |

### Types

```typescript
type ConnectionType = 'bigquery' // extensible: | 'snowflake' | 'redshift' | ...

interface WarehouseConnector {
  executeQuery(sql: string, options?: QueryOptions): Promise<QueryResult>
  getQuerySchema(sql: string): Promise<ColumnSchema[]>
  testConnection(): Promise<TestResult>
}

type QueryOptions = {
  maxRows?: number       // Limit result size (default: 10000)
  timeoutMs?: number     // Query timeout (default: 30000)
}

type QueryResult = {
  columns: ColumnSchema[]
  rows: Record<string, unknown>[]
  rowCount: number
  bytesProcessed?: number  // BQ-specific, useful for cost awareness
  durationMs: number
}

type ColumnSchema = {
  name: string
  type: string           // Normalized type: 'string' | 'number' | 'boolean' | 'date' | 'json' | 'unknown'
  originalType: string   // Warehouse-native type: 'STRING', 'INT64', 'TIMESTAMP', etc.
  nullable: boolean
}

type TestResult = {
  success: boolean
  error?: string
  latencyMs: number
}
```

### BigQuery-specific config shape

```typescript
type BigQueryConfig = {
  projectId: string
  serviceAccountKey: string  // JSON string of the service account key file
  defaultDataset?: string    // Optional default dataset for unqualified table names
  location?: string          // BQ processing location (default: 'US')
}
```

## Dependencies

None. Warehouse Connectors is a leaf node. It only depends on external warehouse services and their client libraries.

| External dependency | What | Package |
|---------------------|------|---------|
| BigQuery | Google Cloud BigQuery API | `@google-cloud/bigquery` |

## Internal design notes

**File layout:**

```
src/
  connectors/
    types.ts              # WarehouseConnector interface, shared types
    factory.ts            # createConnector factory function
    bigquery/
      index.ts            # BigQueryConnector class implementing WarehouseConnector
      config.ts           # BQ-specific config validation (Zod schema)
      type-map.ts         # BQ types → normalized types mapping
```

**BigQuery implementation:**

- Use `@google-cloud/bigquery` SDK
- Authenticate with the service account JSON key from config
- `executeQuery` runs the query with `query()` method, applies `maxRows` as LIMIT if needed
- `getQuerySchema` uses BQ's dry-run feature (`dryRun: true` job option) — this returns column schema without executing the query or incurring cost. This is the key enabler for cheap dry-run validation.
- `testConnection` runs a trivial query like `SELECT 1` to verify auth and connectivity
- Type mapping: `STRING → string`, `INT64/FLOAT64/NUMERIC → number`, `BOOL → boolean`, `DATE/DATETIME/TIMESTAMP → date`, `STRUCT/JSON → json`, everything else → `unknown`

**Adding a new connector:**

1. Create `src/connectors/<warehouse>/index.ts` implementing `WarehouseConnector`
2. Add the type to `ConnectionType` union
3. Add a case to the factory in `factory.ts`
4. No other components need to change

## Resolved decisions

- **Query parameterization** — Not v1. The `QueryOptions` type can eventually include `params: Record<string, unknown>`, but for now users hardcode values in SQL or use BQ functions like `CURRENT_DATE()` for time-relative queries.
- **Result size limits** — Default max 10,000 rows per query. Configurable per job via a `maxRows` field. Preview queries always cap at 100 rows. The UI shows a warning if the query hits the limit. Protects against accidental `SELECT * FROM users` trying to email millions.
- **Cost guardrails** — Surface `bytesProcessed` in the UI after query preview and dry run. BQ's dry-run returns this for free. Display as "This query will scan 2.3 GB (~$0.01)". No hard limit enforced in v1 — just informational.
