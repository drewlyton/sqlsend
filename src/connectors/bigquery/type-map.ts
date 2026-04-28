/**
 * Mapping from BigQuery native column types to normalized types used
 * throughout the app. Keeps the UI and domain logic warehouse-agnostic.
 */
const BQ_TYPE_MAP: Record<string, string> = {
  // Strings
  STRING: 'string',
  BYTES: 'string',

  // Numbers
  INT64: 'number',
  INTEGER: 'number',
  FLOAT64: 'number',
  FLOAT: 'number',
  NUMERIC: 'number',
  BIGNUMERIC: 'number',

  // Booleans
  BOOL: 'boolean',
  BOOLEAN: 'boolean',

  // Date / time
  DATE: 'date',
  DATETIME: 'date',
  TIMESTAMP: 'date',
  TIME: 'date',

  // Structured / nested
  STRUCT: 'json',
  RECORD: 'json',
  JSON: 'json',
}

/** Map a BigQuery native type string to a normalized type. */
export function mapBigQueryType(bqType: string): string {
  return BQ_TYPE_MAP[bqType.toUpperCase()] ?? 'unknown'
}
