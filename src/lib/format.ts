const TIME_ZONE = 'Asia/Manila'

const dateTimeFormat = new Intl.DateTimeFormat('en-PH', {
  timeZone: TIME_ZONE,
  dateStyle: 'medium',
  timeStyle: 'short',
})

const dateFormat = new Intl.DateTimeFormat('en-PH', {
  timeZone: TIME_ZONE,
  dateStyle: 'medium',
})

const timeFormat = new Intl.DateTimeFormat('en-PH', {
  timeZone: TIME_ZONE,
  timeStyle: 'short',
})

const EMPTY = '—'

export function formatDateTime(value: string | null | undefined): string {
  return value ? dateTimeFormat.format(new Date(value)) : EMPTY
}

export function formatDate(value: string | null | undefined): string {
  return value ? dateFormat.format(new Date(value)) : EMPTY
}

export function formatTime(value: string | null | undefined): string {
  return value ? timeFormat.format(new Date(value)) : EMPTY
}

// event_date is a date-only string; anchor it to Manila midnight so it never shifts a day.
export function formatEventDate(value: string | null | undefined): string {
  return value ? dateFormat.format(new Date(`${value}T00:00:00+08:00`)) : EMPTY
}

const relativeTimeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

// Relative labels for live dashboards; callers re-render to keep them current.
export function formatRelativeTime(value: string | null | undefined): string {
  if (!value) return EMPTY

  const diff = new Date(value).getTime() - Date.now()
  const abs = Math.abs(diff)

  if (abs < 60_000) return 'just now'
  if (abs < 3_600_000) return relativeTimeFormat.format(Math.trunc(diff / 60_000), 'minute')
  if (abs < 86_400_000) return relativeTimeFormat.format(Math.trunc(diff / 3_600_000), 'hour')
  return relativeTimeFormat.format(Math.trunc(diff / 86_400_000), 'day')
}

// YYYY-MM-DD in Manila, for file names.
export function manilaDateStamp(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date())
}
