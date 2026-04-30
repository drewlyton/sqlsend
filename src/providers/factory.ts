import { KnockProvider } from './knock/index'
import { validateKnockConfig } from './knock/config'
import { PostmarkProvider } from './postmark/index'
import { validatePostmarkConfig } from './postmark/config'
import { LoopsProvider } from './loops/index'
import { validateLoopsConfig } from './loops/config'
import type { ProviderType, SendProvider } from './types'

/**
 * Create a send provider instance for the given type and config.
 * Validates the config before constructing the provider.
 */
export function createProvider(
  type: ProviderType,
  config: Record<string, unknown>,
): SendProvider {
  switch (type) {
    case 'knock':
      return new KnockProvider(validateKnockConfig(config))
    case 'postmark':
      validatePostmarkConfig(config)
      return new PostmarkProvider()
    case 'loops':
      return new LoopsProvider(validateLoopsConfig(config))
    default:
      throw new Error(`Unsupported provider type: ${type as string}`)
  }
}
