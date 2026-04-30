/**
 * Mapping from PostgreSQL type OIDs to normalized types used
 * throughout the app. Keeps the UI and domain logic warehouse-agnostic.
 *
 * OID values come from pg_type in a standard PostgreSQL installation.
 * See: https://www.postgresql.org/docs/current/catalog-pg-type.html
 */
const PG_OID_MAP: Record<number, { name: string; normalized: string }> = {
  // Booleans
  16: { name: 'bool', normalized: 'boolean' },

  // Numbers
  20: { name: 'int8', normalized: 'number' },
  21: { name: 'int2', normalized: 'number' },
  23: { name: 'int4', normalized: 'number' },
  26: { name: 'oid', normalized: 'number' },
  700: { name: 'float4', normalized: 'number' },
  701: { name: 'float8', normalized: 'number' },
  790: { name: 'money', normalized: 'number' },
  1700: { name: 'numeric', normalized: 'number' },

  // Strings
  18: { name: 'char', normalized: 'string' },
  19: { name: 'name', normalized: 'string' },
  25: { name: 'text', normalized: 'string' },
  1042: { name: 'bpchar', normalized: 'string' },
  1043: { name: 'varchar', normalized: 'string' },
  2950: { name: 'uuid', normalized: 'string' },

  // Date / time
  1082: { name: 'date', normalized: 'date' },
  1083: { name: 'time', normalized: 'date' },
  1114: { name: 'timestamp', normalized: 'date' },
  1184: { name: 'timestamptz', normalized: 'date' },
  1186: { name: 'interval', normalized: 'date' },
  1266: { name: 'timetz', normalized: 'date' },

  // JSON
  114: { name: 'json', normalized: 'json' },
  3802: { name: 'jsonb', normalized: 'json' },

  // Binary / misc
  17: { name: 'bytea', normalized: 'string' },
}

/**
 * Map a PostgreSQL type OID to a normalized type string.
 * Returns 'unknown' for unrecognized OIDs.
 */
export function mapPostgresOid(oid: number): { name: string; normalized: string } {
  return PG_OID_MAP[oid] ?? { name: `oid(${oid})`, normalized: 'unknown' }
}
