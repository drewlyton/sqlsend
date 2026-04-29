import { describe, it, expect } from 'vitest'
import { validateKnockConfig } from './config'

describe('validateKnockConfig', () => {
  it('accepts a valid config with apiKey and serviceToken', () => {
    const config = validateKnockConfig({
      apiKey: 'sk_test_abc123',
      serviceToken: 'knock_st_test456',
    })
    expect(config.apiKey).toBe('sk_test_abc123')
    expect(config.serviceToken).toBe('knock_st_test456')
  })

  it('rejects config with missing apiKey', () => {
    expect(() =>
      validateKnockConfig({ serviceToken: 'knock_st_test' }),
    ).toThrow('Invalid Knock config')
  })

  it('rejects config with empty apiKey', () => {
    expect(() =>
      validateKnockConfig({ apiKey: '', serviceToken: 'knock_st_test' }),
    ).toThrow('API key is required')
  })

  it('rejects config with missing serviceToken', () => {
    expect(() =>
      validateKnockConfig({ apiKey: 'sk_test' }),
    ).toThrow('Invalid Knock config')
  })

  it('rejects config with empty serviceToken', () => {
    expect(() =>
      validateKnockConfig({ apiKey: 'sk_test', serviceToken: '' }),
    ).toThrow('Service token is required')
  })

  it('rejects non-object config', () => {
    expect(() => validateKnockConfig(null)).toThrow('Invalid Knock config')
    expect(() => validateKnockConfig('not-an-object')).toThrow(
      'Invalid Knock config',
    )
  })

  it('ignores extra properties', () => {
    const config = validateKnockConfig({
      apiKey: 'sk_test',
      serviceToken: 'knock_st_test',
      extra: 'ignored',
    })
    expect(config.apiKey).toBe('sk_test')
    expect(config.serviceToken).toBe('knock_st_test')
  })
})
