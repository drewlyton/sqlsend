import { useMemo } from 'react'
import { Cron } from 'croner'

// ---------------------------------------------------------------------------
// Schedule picker — cron text input with human-readable preview
// ---------------------------------------------------------------------------

type SchedulePickerProps = {
  value: string
  onChange: (value: string) => void
  id?: string
}

/**
 * Cron expression input with inline preview showing a human-readable
 * description and the next 3 upcoming run times.
 */
export function SchedulePicker({ value, onChange, id }: SchedulePickerProps) {
  const parsed = useMemo(() => parseCron(value), [value])

  return (
    <div>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0 9 * * 1-5"
        className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 font-mono text-sm shadow-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
      />

      {value.trim() === '' && (
        <p className="mt-1 text-xs text-gray-500">
          Cron expression. Leave blank for manual-only.
        </p>
      )}

      {value.trim() !== '' && parsed.error && (
        <p className="mt-1 text-xs text-red-600">{parsed.error}</p>
      )}

      {value.trim() !== '' && !parsed.error && parsed.description && (
        <div className="mt-1.5 space-y-1">
          <p className="text-xs text-gray-700">{parsed.description}</p>
          {parsed.nextRuns.length > 0 && (
            <div className="text-xs text-gray-500">
              <span className="font-medium">Next runs:</span>{' '}
              {parsed.nextRuns.map((d, i) => (
                <span key={i}>
                  {i > 0 && <span className="mx-1">&middot;</span>}
                  {formatDateTime(d)}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Cron preview for read-only display (job detail, jobs list)
// ---------------------------------------------------------------------------

type ScheduleDisplayProps = {
  expression: string
  enabled: boolean
  /** Number of upcoming runs to show. Defaults to 3. */
  nextRunCount?: number
}

/**
 * Read-only display of a cron schedule with human-readable description
 * and upcoming run times.
 */
export function ScheduleDisplay({
  expression,
  enabled,
  nextRunCount = 3,
}: ScheduleDisplayProps) {
  const parsed = useMemo(() => parseCron(expression), [expression])

  if (parsed.error) {
    return (
      <span className="font-mono text-xs text-red-600">
        {expression} (invalid)
      </span>
    )
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs">{expression}</span>
        {!enabled && (
          <span className="text-xs text-gray-400">(paused)</span>
        )}
      </div>
      {parsed.description && (
        <p className="text-xs text-gray-600">{parsed.description}</p>
      )}
      {enabled && parsed.nextRuns.length > 0 && (
        <div className="text-xs text-gray-500">
          {parsed.nextRuns.slice(0, nextRunCount).map((d, i) => (
            <div key={i}>{formatDateTime(d)}</div>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Get just the next run time for a cron expression.
 * Returns null if the expression is invalid or there are no upcoming runs.
 */
export function getNextRunTime(expression: string): Date | null {
  try {
    const cron = new Cron(expression)
    return cron.nextRun() ?? null
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type ParsedCron = {
  description: string | null
  nextRuns: Date[]
  error: string | null
}

function parseCron(expression: string): ParsedCron {
  const trimmed = expression.trim()
  if (!trimmed) {
    return { description: null, nextRuns: [], error: null }
  }

  try {
    const cron = new Cron(trimmed)
    const nextRuns = cron.nextRuns(3)
    const description = describeCron(trimmed)
    return { description, nextRuns, error: null }
  } catch {
    return {
      description: null,
      nextRuns: [],
      error: 'Invalid cron expression',
    }
  }
}

/**
 * Generate a human-readable description of a cron expression.
 * Covers common patterns; falls back to the raw expression for complex ones.
 */
function describeCron(expr: string): string {
  const parts = expr.trim().split(/\s+/)
  if (parts.length < 5 || parts.length > 6) return expr

  // For 6-part cron (with seconds), skip the seconds field for description
  const [minute, hour, dom, month, dow] =
    parts.length === 6 ? parts.slice(1) : parts

  // Every minute
  if (
    minute === '*' &&
    hour === '*' &&
    dom === '*' &&
    month === '*' &&
    dow === '*'
  ) {
    return 'Every minute'
  }

  // Every hour at :MM
  if (
    minute !== '*' &&
    hour === '*' &&
    dom === '*' &&
    month === '*' &&
    dow === '*'
  ) {
    return `Every hour at :${minute!.padStart(2, '0')}`
  }

  // Daily at HH:MM
  if (
    minute !== '*' &&
    hour !== '*' &&
    dom === '*' &&
    month === '*' &&
    dow === '*'
  ) {
    return `Daily at ${formatTime(hour!, minute!)}`
  }

  // Weekly (specific days)
  if (
    minute !== '*' &&
    hour !== '*' &&
    dom === '*' &&
    month === '*' &&
    dow !== '*'
  ) {
    const days = parseDow(dow!)
    if (days) {
      return `${days} at ${formatTime(hour!, minute!)}`
    }
  }

  // Monthly (specific day of month)
  if (
    minute !== '*' &&
    hour !== '*' &&
    dom !== '*' &&
    month === '*' &&
    dow === '*'
  ) {
    return `Monthly on day ${dom} at ${formatTime(hour!, minute!)}`
  }

  return expr
}

function formatTime(hour: string, minute: string): string {
  const h = parseInt(hour, 10)
  const m = minute.padStart(2, '0')
  if (isNaN(h)) return `${hour}:${m}`
  const period = h >= 12 ? 'PM' : 'AM'
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h
  return `${h12}:${m} ${period}`
}

const DOW_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const DOW_SHORT: Record<string, number> = {
  sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6,
}

function parseDow(dow: string): string | null {
  // Handle ranges like "1-5" or "mon-fri"
  const rangeMatch = dow.match(/^(\w+)-(\w+)$/)
  if (rangeMatch) {
    const start = parseSingleDow(rangeMatch[1]!)
    const end = parseSingleDow(rangeMatch[2]!)
    if (start !== null && end !== null) {
      if (start === 1 && end === 5) return 'Weekdays'
      if (start === 0 && end === 6) return 'Every day'
      return `${DOW_NAMES[start]} through ${DOW_NAMES[end]}`
    }
  }

  // Handle comma-separated like "1,3,5"
  const parts = dow.split(',')
  const days = parts.map(parseSingleDow)
  if (days.every((d) => d !== null)) {
    const names = days.map((d) => DOW_NAMES[d!])
    if (names.length === 1) return `Every ${names[0]}`
    return `Every ${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  }

  return null
}

function parseSingleDow(val: string): number | null {
  const num = parseInt(val, 10)
  if (!isNaN(num) && num >= 0 && num <= 7) {
    return num === 7 ? 0 : num // 7 = Sunday in some cron flavors
  }
  return DOW_SHORT[val.toLowerCase()] ?? null
}

function formatDateTime(date: Date): string {
  return date.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
