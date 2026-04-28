/**
 * Format a byte count into a human-readable string.
 *
 * @example formatBytes(340)       → "340 B"
 * @example formatBytes(1024)      → "1.0 KB"
 * @example formatBytes(1048576)   → "1.0 MB"
 * @example formatBytes(1073741824) → "1.0 GB"
 */
export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'

  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const k = 1024
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  const index = Math.min(i, units.length - 1)

  if (index === 0) return `${bytes} B`

  const value = bytes / Math.pow(k, index)
  return `${value.toFixed(1)} ${units[index]}`
}
