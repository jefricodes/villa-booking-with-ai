const DAY_MS = 86_400_000

/** The villas are in Ubud, Bali (WITA, UTC+8). */
export const VILLA_TIME_ZONE = 'Asia/Makassar'
export const VILLA_TIME_LABEL = 'WITA'

export function isValidISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  // Round-trip rejects rolled-over dates such as 2026-02-30.
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  const start = Date.parse(`${checkIn}T00:00:00Z`)
  const end = Date.parse(`${checkOut}T00:00:00Z`)
  return Math.round((end - start) / DAY_MS)
}

/**
 * Today's calendar date at the villa, not on the viewer/server timezone.
 * Keeps date-only values stable for guests abroad.
 */
export function todayISO(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: VILLA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** Parse a D1 timestamp (`YYYY-MM-DD HH:MM:SS`, UTC) or an ISO string. */
export function parseTimestamp(value: string): Date | null {
  const sqliteTimestamp = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/
  const normalized = sqliteTimestamp.test(value)
    ? `${value.replace(' ', 'T')}Z`
    : value
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * Format an instant in the villa's local time (WITA, UTC+8) with an explicit
 * label, so guests and admins read the same clock as the villa in Bali.
 */
export function formatDateTimeVilla(value: string | null | undefined): string {
  if (!value) return '-'
  const date = parseTimestamp(value)
  if (!date) return value
  const formatted = new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: VILLA_TIME_ZONE,
  }).format(date)
  return `${formatted} ${VILLA_TIME_LABEL}`
}

/**
 * Format a date-only value (`YYYY-MM-DD`). Parsed and formatted in UTC on
 * purpose: it is a calendar date, so it must never shift between timezones.
 */
export function formatDateID(value: string): string {
  const date = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

export function formatIDR(amount: number): string {
  const digits = String(Math.round(amount))
  return `Rp ${digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
}
