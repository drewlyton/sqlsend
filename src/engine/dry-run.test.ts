import { describe, it, expect } from 'vitest'
import { validateColumnMapping } from './dry-run'
import type { ColumnSchema } from '#/connectors/types'

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

/** Shorthand to create a ColumnSchema from just a name. */
function col(name: string): ColumnSchema {
  return { name, type: 'string', originalType: 'STRING', nullable: true }
}

// ---------------------------------------------------------------------------
// Tests for validateColumnMapping
// ---------------------------------------------------------------------------

describe('validateColumnMapping', () => {
  it('reports valid when all required variables are mapped', () => {
    const queryColumns = [col('email'), col('first_name'), col('last_name')]
    const requiredVariables = ['email', 'first_name']
    const columnMapping = { email: 'email', first_name: 'first_name' }

    const result = validateColumnMapping(queryColumns, requiredVariables, columnMapping)

    expect(result.missingVariables).toEqual([])
    expect(result.unmappedColumns).toEqual(['last_name'])
  })

  it('reports missing variables when a required variable has no mapped column', () => {
    const queryColumns = [col('email'), col('first_name')]
    const requiredVariables = ['email', 'first_name', 'trial_end_date']
    const columnMapping = { email: 'email', first_name: 'first_name' }

    const result = validateColumnMapping(queryColumns, requiredVariables, columnMapping)

    expect(result.missingVariables).toEqual(['trial_end_date'])
    expect(result.unmappedColumns).toEqual([])
  })

  it('reports unmapped columns that are not used by the template', () => {
    const queryColumns = [col('email'), col('first_name'), col('internal_id'), col('debug_flag')]
    const requiredVariables = ['email', 'first_name']
    const columnMapping = { email: 'email', first_name: 'first_name' }

    const result = validateColumnMapping(queryColumns, requiredVariables, columnMapping)

    expect(result.missingVariables).toEqual([])
    expect(result.unmappedColumns).toEqual(['internal_id', 'debug_flag'])
  })

  it('handles column mapping where column name differs from variable name', () => {
    const queryColumns = [col('user_email'), col('fname')]
    const requiredVariables = ['email', 'first_name']
    const columnMapping = { user_email: 'email', fname: 'first_name' }

    const result = validateColumnMapping(queryColumns, requiredVariables, columnMapping)

    expect(result.missingVariables).toEqual([])
    expect(result.unmappedColumns).toEqual([])
  })

  it('handles empty column mapping — all variables are missing', () => {
    const queryColumns = [col('email'), col('first_name')]
    const requiredVariables = ['email', 'first_name']
    const columnMapping = {}

    const result = validateColumnMapping(queryColumns, requiredVariables, columnMapping)

    expect(result.missingVariables).toEqual(['email', 'first_name'])
    expect(result.unmappedColumns).toEqual(['email', 'first_name'])
  })

  it('handles empty required variables — all columns are unmapped', () => {
    const queryColumns = [col('email'), col('first_name')]
    const requiredVariables: string[] = []
    const columnMapping = {}

    const result = validateColumnMapping(queryColumns, requiredVariables, columnMapping)

    expect(result.missingVariables).toEqual([])
    expect(result.unmappedColumns).toEqual(['email', 'first_name'])
  })

  it('handles empty query columns — all variables are missing', () => {
    const queryColumns: ColumnSchema[] = []
    const requiredVariables = ['email', 'first_name']
    const columnMapping = {}

    const result = validateColumnMapping(queryColumns, requiredVariables, columnMapping)

    expect(result.missingVariables).toEqual(['email', 'first_name'])
    expect(result.unmappedColumns).toEqual([])
  })

  it('handles everything empty', () => {
    const result = validateColumnMapping([], [], {})

    expect(result.missingVariables).toEqual([])
    expect(result.unmappedColumns).toEqual([])
  })

  it('handles partial mapping — some variables mapped, some missing', () => {
    const queryColumns = [col('email'), col('name'), col('plan_type')]
    const requiredVariables = ['email', 'first_name', 'plan_type']
    const columnMapping = { email: 'email', plan_type: 'plan_type' }

    const result = validateColumnMapping(queryColumns, requiredVariables, columnMapping)

    expect(result.missingVariables).toEqual(['first_name'])
    expect(result.unmappedColumns).toEqual(['name'])
  })

  it('handles mapping where one column maps to a variable but another required variable is missing', () => {
    const queryColumns = [col('email'), col('user_id')]
    const requiredVariables = ['email', 'first_name', 'user_id']
    const columnMapping = { email: 'email', user_id: 'user_id' }

    const result = validateColumnMapping(queryColumns, requiredVariables, columnMapping)

    expect(result.missingVariables).toEqual(['first_name'])
    expect(result.unmappedColumns).toEqual([])
  })

  it('does not count a mapping to a non-existent query column as unmapped', () => {
    // If the mapping references a column that doesn't exist in queryColumns,
    // it still "covers" the variable (the schema check would catch this separately).
    const queryColumns = [col('email')]
    const requiredVariables = ['email', 'first_name']
    const columnMapping = { email: 'email', ghost_column: 'first_name' }

    const result = validateColumnMapping(queryColumns, requiredVariables, columnMapping)

    // first_name IS mapped (via ghost_column), so it shouldn't be missing
    expect(result.missingVariables).toEqual([])
    // email is mapped, ghost_column is not in queryColumns so it doesn't show as unmapped
    expect(result.unmappedColumns).toEqual([])
  })
})
