import { describe, it, expect } from 'vitest'
import { mapBigQueryType } from './type-map'

describe('mapBigQueryType', () => {
  it.each([
    ['STRING', 'string'],
    ['BYTES', 'string'],
    ['INT64', 'number'],
    ['INTEGER', 'number'],
    ['FLOAT64', 'number'],
    ['FLOAT', 'number'],
    ['NUMERIC', 'number'],
    ['BIGNUMERIC', 'number'],
    ['BOOL', 'boolean'],
    ['BOOLEAN', 'boolean'],
    ['DATE', 'date'],
    ['DATETIME', 'date'],
    ['TIMESTAMP', 'date'],
    ['TIME', 'date'],
    ['STRUCT', 'json'],
    ['RECORD', 'json'],
    ['JSON', 'json'],
  ])('maps %s to %s', (bqType, expected) => {
    expect(mapBigQueryType(bqType)).toBe(expected)
  })

  it('is case-insensitive', () => {
    expect(mapBigQueryType('string')).toBe('string')
    expect(mapBigQueryType('Int64')).toBe('number')
    expect(mapBigQueryType('Timestamp')).toBe('date')
  })

  it('maps unknown types to "unknown"', () => {
    expect(mapBigQueryType('GEOGRAPHY')).toBe('unknown')
    expect(mapBigQueryType('RANGE')).toBe('unknown')
    expect(mapBigQueryType('WHATEVER')).toBe('unknown')
  })
})
