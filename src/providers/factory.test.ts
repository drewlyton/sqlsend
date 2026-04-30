import { describe, it, expect } from 'vitest'
import { createProvider } from './factory'
import { KnockProvider } from './knock/index'
import { PostmarkProvider } from './postmark/index'
import { LoopsProvider } from './loops/index'
import type { ProviderType } from './types'

describe('createProvider factory', () => {
  // -------------------------------------------------------------------------
  // Routing — correct provider instance per type
  // -------------------------------------------------------------------------

  it('returns a KnockProvider for type "knock"', () => {
    const provider = createProvider('knock', {
      apiKey: 'sk_test_123',
      serviceToken: 'knock_st_test456',
    })
    expect(provider).toBeInstanceOf(KnockProvider)
  })

  it('returns a PostmarkProvider for type "postmark"', () => {
    const provider = createProvider('postmark', {
      serverToken: 'tok_test_123',
      senderEmail: 'test@example.com',
    })
    expect(provider).toBeInstanceOf(PostmarkProvider)
  })

  it('returns a LoopsProvider for type "loops"', () => {
    const provider = createProvider('loops', { apiKey: 'lp_test_123' })
    expect(provider).toBeInstanceOf(LoopsProvider)
  })

  // -------------------------------------------------------------------------
  // Config validation — rejects invalid configs
  // -------------------------------------------------------------------------

  it('throws for knock with missing apiKey', () => {
    expect(() =>
      createProvider('knock', { serviceToken: 'knock_st_test' }),
    ).toThrow()
  })

  it('throws for knock with empty apiKey', () => {
    expect(() =>
      createProvider('knock', { apiKey: '', serviceToken: 'knock_st_test' }),
    ).toThrow()
  })

  it('throws for knock with wrong apiKey prefix', () => {
    expect(() =>
      createProvider('knock', { apiKey: 'knock_st_wrong', serviceToken: 'knock_st_test' }),
    ).toThrow()
  })

  it('throws for knock with missing serviceToken', () => {
    expect(() =>
      createProvider('knock', { apiKey: 'sk_test_abc' }),
    ).toThrow()
  })

  it('throws for knock with wrong serviceToken prefix', () => {
    expect(() =>
      createProvider('knock', { apiKey: 'sk_test_abc', serviceToken: 'sk_test_wrong' }),
    ).toThrow()
  })

  it('throws for postmark with missing serverToken', () => {
    expect(() =>
      createProvider('postmark', { senderEmail: 'test@example.com' }),
    ).toThrow()
  })

  it('throws for postmark with empty serverToken', () => {
    expect(() =>
      createProvider('postmark', { serverToken: '', senderEmail: 'test@example.com' }),
    ).toThrow()
  })

  it('throws for postmark with missing senderEmail', () => {
    expect(() =>
      createProvider('postmark', { serverToken: 'tok_test_123' }),
    ).toThrow()
  })

  it('throws for postmark with invalid senderEmail', () => {
    expect(() =>
      createProvider('postmark', { serverToken: 'tok_test_123', senderEmail: 'not-an-email' }),
    ).toThrow()
  })

  it('throws for loops with missing apiKey', () => {
    expect(() => createProvider('loops', {})).toThrow()
  })

  it('throws for loops with empty apiKey', () => {
    expect(() => createProvider('loops', { apiKey: '' })).toThrow()
  })

  // -------------------------------------------------------------------------
  // Unknown type
  // -------------------------------------------------------------------------

  it('throws for an unsupported provider type', () => {
    expect(() =>
      createProvider('unknown' as ProviderType, { apiKey: 'test' }),
    ).toThrow('Unsupported provider type: unknown')
  })
})
