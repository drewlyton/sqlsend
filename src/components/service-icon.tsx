/**
 * Service icons using favicons from the actual service websites.
 * Falls back to the first letter of the service name if the image fails to load.
 */

import { useState } from 'react'

const SERVICE_CONFIG: Record<string, { label: string; favicon: string }> = {
  bigquery: {
    label: 'BigQuery',
    favicon: 'https://cloud.google.com/favicon.ico',
  },
  postgres: {
    label: 'PostgreSQL',
    favicon: 'https://www.postgresql.org/favicon.ico',
  },
  knock: {
    label: 'Knock',
    favicon: 'https://knock.app/favicon/favicon.svg',
  },
  postmark: {
    label: 'Postmark',
    favicon: 'https://postmarkapp.com/favicon.ico',
  },
  loops: {
    label: 'Loops',
    favicon: 'https://framerusercontent.com/images/vqkUynWM9t1cVWKFlqiYLmA1w.png',
  },
}

/** Returns the display name for a service type, e.g. 'bigquery' → 'BigQuery'. */
export function serviceLabel(type: string): string {
  return SERVICE_CONFIG[type]?.label ?? type
}

// ---------------------------------------------------------------------------
// ServiceIcon — renders the service's favicon
// ---------------------------------------------------------------------------

interface ServiceIconProps {
  type: string
  size?: number
  className?: string
}

export function ServiceIcon({ type, size = 16, className }: ServiceIconProps) {
  const [errored, setErrored] = useState(false)
  const config = SERVICE_CONFIG[type]

  if (!config || errored) {
    // Fallback: first letter in a muted circle
    const letter = (config?.label ?? type).charAt(0).toUpperCase()
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-medium text-muted-foreground ${className ?? ''}`}
        style={{ width: size, height: size }}
        aria-hidden
      >
        {letter}
      </span>
    )
  }

  return (
    <img
      src={config.favicon}
      alt={config.label}
      width={size}
      height={size}
      className={`shrink-0 self-center object-contain ${className ?? ''}`}
      style={{ minWidth: size, maxWidth: size, minHeight: size, maxHeight: size }}
      onError={() => setErrored(true)}
    />
  )
}

// ---------------------------------------------------------------------------
// ServiceBadge — icon + label inline
// ---------------------------------------------------------------------------

interface ServiceBadgeProps {
  type: string
  size?: number
  className?: string
}

/** Renders a service icon followed by the display name. */
export function ServiceBadge({ type, size = 16, className }: ServiceBadgeProps) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className ?? ''}`}>
      <ServiceIcon type={type} size={size} />
      {serviceLabel(type)}
    </span>
  )
}
