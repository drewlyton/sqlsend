import { describe, it, expect } from 'vitest'
import { validateKnockConfig } from './config'

describe('validateKnockConfig', () => {
  it('accepts a valid config with apiKey', () => {
    const config = validateKnockConfig({ apiKey: 'sk_test_abc123' })
    expect(config.apiKey).toBe('sk_test_abc123')
  })

  it('rejects config with missing apiKey', () => {
    expect(() => validateKnockConfig({})).toThrow('Invalid Knock config')
  })

  it('rejects config with empty apiKey', () => {
    expect(() => validateKnockConfig({ apiKey: '' })).toThrow('API key is required')
  })

  it('rejects non-object config', () => {
    expect(() => validateKnockConfig(null)).toThrow('Invalid Knock config')
    expect(() => validateKnockConfig('not-an-object')).toThrow('Invalid Knock config')
  })

  it('ignores extra properties', () => {
    const config = validateKnockConfig({ apiKey: 'sk_test', extra: 'ignored' })
    expect(config.apiKey).toBe('sk_test')
  })
})
