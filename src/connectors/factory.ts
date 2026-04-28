import { BigQueryConnector } from './bigquery/index'
import { validateBigQueryConfig } from './bigquery/config'
import type { ConnectionType, WarehouseConnector } from './types'

/**
 * Create a warehouse connector instance for the given type and config.
 * Validates the config before constructing the connector.
 *
 * @param devMode - When true, allows optional serviceAccountKey (uses ADC).
 */
export function createConnector(
  type: ConnectionType,
  config: Record<string, unknown>,
  devMode = false,
): WarehouseConnector {
  switch (type) {
    case 'bigquery':
      return new BigQueryConnector(validateBigQueryConfig(config, devMode))
    default:
      throw new Error(`Unsupported connection type: ${type as string}`)
  }
}
