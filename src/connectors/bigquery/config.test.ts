import { describe, it, expect } from 'vitest'
import { validateBigQueryConfig } from './config'

const validKey = JSON.stringify({ type: 'service_account', project_id: 'test' })

describe('validateBigQueryConfig (production)', () => {
  it('accepts a valid config with all required fields', () => {
    const config = validateBigQueryConfig({
      projectId: 'my-project',
      serviceAccountKey: validKey,
    })

    expect(config.projectId).toBe('my-project')
    expect(config.serviceAccountKey).toBe(validKey)
    expect(config.location).toBe('US') // default
  })

  it('accepts optional fields', () => {
    const config = validateBigQueryConfig({
      projectId: 'my-project',
      serviceAccountKey: validKey,
      defaultDataset: 'analytics',
      location: 'EU',
    })

    expect(config.defaultDataset).toBe('analytics')
    expect(config.location).toBe('EU')
  })

  it('throws when projectId is missing', () => {
    expect(() =>
      validateBigQueryConfig({ serviceAccountKey: validKey }),
    ).toThrow('Invalid BigQuery config')
  })

  it('throws when serviceAccountKey is missing', () => {
    expect(() =>
      validateBigQueryConfig({ projectId: 'my-project' }),
    ).toThrow('Invalid BigQuery config')
  })

  it('throws when serviceAccountKey is not valid JSON', () => {
    expect(() =>
      validateBigQueryConfig({
        projectId: 'my-project',
        serviceAccountKey: 'not-json',
      }),
    ).toThrow('Service account key must be valid JSON')
  })

  it('throws when given a completely wrong input', () => {
    expect(() => validateBigQueryConfig(null)).toThrow()
    expect(() => validateBigQueryConfig('string')).toThrow()
    expect(() => validateBigQueryConfig(42)).toThrow()
  })
})

describe('validateBigQueryConfig (dev mode)', () => {
  const devMode = true

  it('accepts config without serviceAccountKey', () => {
    const config = validateBigQueryConfig(
      { projectId: 'my-project' },
      devMode,
    )

    expect(config.projectId).toBe('my-project')
    expect(config.serviceAccountKey).toBeUndefined()
    expect(config.location).toBe('US')
  })

  it('accepts config with a valid serviceAccountKey', () => {
    const config = validateBigQueryConfig(
      { projectId: 'my-project', serviceAccountKey: validKey },
      devMode,
    )

    expect(config.serviceAccountKey).toBe(validKey)
  })

  it('throws when serviceAccountKey is present but not valid JSON', () => {
    expect(() =>
      validateBigQueryConfig(
        { projectId: 'my-project', serviceAccountKey: 'not-json' },
        devMode,
      ),
    ).toThrow('Service account key must be valid JSON')
  })

  it('still requires projectId', () => {
    expect(() => validateBigQueryConfig({}, devMode)).toThrow(
      'Invalid BigQuery config',
    )
  })
})
