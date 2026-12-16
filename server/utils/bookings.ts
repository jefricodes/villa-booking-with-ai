import { and, eq, gt, isNull, lt, lte, ne, or, sql } from 'drizzle-orm'
import type { AppDB } from './db'
import { bookings } from '../database/schema'
import type { Booking } from '../database/schema'
import { PAYMENT_WINDOW_MS, type BookingStatus } from '../../shared/utils/booking'

export const STATUS_LABELS: Record<BookingStatus, string> = {
  pending_payment: 'Menunggu pembayaran',
  confirmed: 'Terkonfirmasi',
  cancelled: 'Dibatalkan',
  expired: 'Kedaluwarsa',
}

export function generateBookingCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  // 10 characters from a 32-symbol alphabet (50 bits). Booking codes are bearer
  // secrets for the public lookup endpoint, so 6 characters was too guessable.
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  const suffix = [...bytes].map(byte => alphabet[byte % alphabet.length]).join('')
  return `VB-${suffix}`
}

export function paymentDeadline(from = Date.now()): string {
  return new Date(from + PAYMENT_WINDOW_MS).toISOString()
}

/**
 * Mark unpaid bookings past their deadline as expired. Called lazily on
 * requests because D1 has no background scheduler.
 */
export async function expireStaleBookings(db: AppDB): Promise<void> {
  const staleCondition = and(
    eq(bookings.status, 'pending_payment'),
    or(
      isNull(bookings.paymentExpiresAt),
      lte(bookings.paymentExpiresAt, new Date().toISOString()),
    )!,
  )
  // Probe first so the common case (nothing stale) does not issue a write.
  const stale = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(staleCondition)
    .limit(1)
    .get()
  if (!stale) return

  await db.update(bookings).set({ status: 'expired' }).where(staleCondition)
}

/**
 * Two stays overlap when one starts before the other ends and ends after
 * the other starts. Only confirmed bookings and unpaid bookings that are
 * still within their payment window hold dates.
 */
export async function findConflictingBooking(
  db: AppDB,
  villaId: number,
  checkIn: string,
  checkOut: string,
  excludeBookingId?: number,
) {
  const now = new Date().toISOString()
  const conditions = [
    eq(bookings.villaId, villaId),
    or(
      eq(bookings.status, 'confirmed'),
      and(eq(bookings.status, 'pending_payment'), gt(bookings.paymentExpiresAt, now)),
    )!,
    lt(bookings.checkIn, checkOut),
    gt(bookings.checkOut, checkIn),
  ]
  if (excludeBookingId) conditions.push(ne(bookings.id, excludeBookingId))

  const row = await db
    .select({
      id: bookings.id,
      code: bookings.code,
      checkIn: bookings.checkIn,
      checkOut: bookings.checkOut,
    })
    .from(bookings)
    .where(and(...conditions))
    .limit(1)
    .get()

  return row ?? null
}

export interface NewBookingValues {
  code: string
  villaId: number
  guestName: string
  guestEmail: string
  guestPhone: string
  checkIn: string
  checkOut: string
  guests: number
  nights: number
  totalPrice: number
  notes: string | null
  paymentExpiresAt: string
}

/**
 * Atomic anti-overlap insert.
 *
 * The availability check and the write are ONE SQL statement
 * (`INSERT ... SELECT ... WHERE NOT EXISTS`), so two concurrent requests can
 * never both pass a separate SELECT and then both insert. D1 serializes the
 * writes; the second statement sees the first committed row and inserts
 * nothing (`meta.changes === 0`).
 *
 * Active stays are confirmed bookings and pending bookings whose payment
 * window has not passed. Cancelled/expired bookings never block a date.
 * An optional per-email pending cap is evaluated inside the same statement so
 * concurrent requests from one email cannot exceed it.
 *
 * Returns the inserted row, or null when a predicate rejects the insert.
 */
export async function insertBookingIfAvailable(
  db: AppDB,
  value: NewBookingValues,
  options: { maxActivePendingPerEmail?: number } = {},
): Promise<Booking | null> {
  const now = new Date().toISOString()
  const emailCap = options.maxActivePendingPerEmail === undefined
    ? sql``
    : sql`AND (
        SELECT COUNT(*) FROM bookings AS pending
        WHERE lower(pending.guest_email) = lower(${value.guestEmail})
          AND pending.status = 'pending_payment'
          AND pending.payment_expires_at > ${now}
      ) < ${options.maxActivePendingPerEmail}`
  const result = await db.run(sql`
    INSERT INTO bookings (
      code, villa_id, guest_name, guest_email, guest_phone,
      check_in, check_out, guests, nights, total_price, status, notes, payment_expires_at
    )
    SELECT
      ${value.code}, ${value.villaId}, ${value.guestName}, ${value.guestEmail}, ${value.guestPhone},
      ${value.checkIn}, ${value.checkOut}, ${value.guests}, ${value.nights}, ${value.totalPrice},
      'pending_payment', ${value.notes}, ${value.paymentExpiresAt}
    WHERE NOT EXISTS (
      SELECT 1 FROM bookings
      WHERE villa_id = ${value.villaId}
        AND check_in < ${value.checkOut}
        AND check_out > ${value.checkIn}
        AND (
          status = 'confirmed'
          OR (status = 'pending_payment' AND payment_expires_at > ${now})
        )
    )
    ${emailCap}
  `)

  if (!result.meta.changes) return null

  // The guard above guarantees this row is ours (code is unique); this read is
  // only to return the typed row, never to decide availability.
  const row = await db.select().from(bookings).where(eq(bookings.code, value.code)).get()
  if (!row) throw new Error('Booking was inserted but could not be read back')
  return row
}

/**
 * Atomic confirmation: only a still-pending, not-yet-expired booking can move
 * to confirmed. Expired/cancelled/confirmed rows make the WHERE clause match
 * nothing, so an old request can never overwrite a terminal status.
 */
export async function confirmBookingIfPending(db: AppDB, bookingId: number): Promise<Booking | null> {
  const now = new Date().toISOString()
  return (await db
    .update(bookings)
    .set({ status: 'confirmed', paidAt: now })
    .where(and(
      eq(bookings.id, bookingId),
      eq(bookings.status, 'pending_payment'),
      gt(bookings.paymentExpiresAt, now),
    ))
    .returning()
    .get()) ?? null
}

/** Atomic self-cancel: only an unpaid booking can be cancelled by the guest. */
export async function cancelBookingIfPending(db: AppDB, bookingId: number): Promise<Booking | null> {
  return (await db
    .update(bookings)
    .set({ status: 'cancelled' })
    .where(and(eq(bookings.id, bookingId), eq(bookings.status, 'pending_payment')))
    .returning()
    .get()) ?? null
}
export interface AtomicBookingStatusChange {
  id: number
  fromStatus: BookingStatus
  patch: {
    status: BookingStatus
    paymentExpiresAt?: string | null
    paidAt?: string | null
  }
  requireFreshPending?: boolean
  rejectOverlap?: boolean
  now?: string
}

/**
 * Apply an admin status transition atomically: the previous status guard,
 * optional fresh-payment-window guard, and optional overlap guard all live in
 * the same UPDATE. This prevents two concurrent admin actions from creating
 * overlapping active bookings between a separate SELECT and UPDATE.
 */
export async function updateBookingStatusAtomically(
  db: AppDB,
  change: AtomicBookingStatusChange,
): Promise<Booking | null> {
  const now = change.now ?? new Date().toISOString()
  const conditions = [
    eq(bookings.id, change.id),
    eq(bookings.status, change.fromStatus),
  ]
  if (change.requireFreshPending) {
    conditions.push(
      eq(bookings.status, 'pending_payment'),
      gt(bookings.paymentExpiresAt, now),
    )
  }
  if (change.rejectOverlap) {
    conditions.push(sql`NOT EXISTS (
      SELECT 1 FROM bookings AS conflicting
      WHERE conflicting.villa_id = ${bookings.villaId}
        AND conflicting.id <> ${bookings.id}
        AND conflicting.check_in < ${bookings.checkOut}
        AND conflicting.check_out > ${bookings.checkIn}
        AND (
          conflicting.status = 'confirmed'
          OR (conflicting.status = 'pending_payment' AND conflicting.payment_expires_at > ${now})
        )
    )`)
  }
  return (await db
    .update(bookings)
    .set(change.patch)
    .where(and(...conditions))
    .returning()
    .get()) ?? null
}
