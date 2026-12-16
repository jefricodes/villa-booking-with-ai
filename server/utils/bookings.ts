import { and, eq, gt, isNull, lte, or, sql } from 'drizzle-orm'
import { createError } from 'h3'
import type { AppDB } from './db'
import type { Booking } from '../database/schema'
import { bookings } from '../database/schema'
import type { BookingStatus } from '../../shared/utils/booking'
import { PAYMENT_WINDOW_MS } from '../../shared/utils/booking'

export const STATUS_LABELS: Record<BookingStatus, string> = {
  pending_payment: 'Menunggu pembayaran',
  confirmed: 'Terkonfirmasi',
  cancelled: 'Dibatalkan',
  expired: 'Kedaluwarsa',
}

export function generateBookingCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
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
  await db
    .update(bookings)
    .set({ status: 'expired' })
    .where(and(
      eq(bookings.status, 'pending_payment'),
      or(
        isNull(bookings.paymentExpiresAt),
        lte(bookings.paymentExpiresAt, new Date().toISOString()),
      )!,
    ))
}

const EXPIRE_SWEEP_INTERVAL_MS = 10_000
let lastExpireSweep = 0

/**
 * Throttled variant for read endpoints so normal reads don't issue an UPDATE
 * on every request. Payment/cancel transitions still expire synchronously.
 */
export async function expireStaleBookingsIfDue(db: AppDB, now = Date.now()): Promise<void> {
  if (now - lastExpireSweep < EXPIRE_SWEEP_INTERVAL_MS) return
  lastExpireSweep = now
  try {
    await expireStaleBookings(db)
  }
  catch (error) {
    lastExpireSweep = 0
    throw error
  }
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
    sql`${bookings.checkIn} < ${checkOut}`,
    sql`${bookings.checkOut} > ${checkIn}`,
  ]
  if (excludeBookingId) conditions.push(sql`${bookings.id} <> ${excludeBookingId}`)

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

export interface NewBookingInput {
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
 * Atomically insert a booking only when no other active booking overlaps the
 * stay (and the optional per-email pending cap has room). A single
 * INSERT ... SELECT ... WHERE NOT EXISTS statement lets SQLite serialize
 * concurrent requests; returns null when a predicate rejects the insert.
 */
export async function insertBookingIfAvailable(
  db: AppDB,
  input: NewBookingInput,
  options: { maxActivePendingPerEmail?: number } = {},
): Promise<Booking | null> {
  const now = new Date().toISOString()
  const emailCap = options.maxActivePendingPerEmail === undefined
    ? sql``
    : sql`AND (
        SELECT COUNT(*) FROM bookings AS pending
        WHERE lower(pending.guest_email) = lower(${input.guestEmail})
          AND pending.status = 'pending_payment'
          AND pending.payment_expires_at > ${now}
      ) < ${options.maxActivePendingPerEmail}`
  const inserted = await db.get<{ id: number }>(sql`
    INSERT INTO bookings (
      code, villa_id, guest_name, guest_email, guest_phone,
      check_in, check_out, guests, nights, total_price, status, notes, payment_expires_at
    )
    SELECT
      ${input.code}, ${input.villaId}, ${input.guestName}, ${input.guestEmail}, ${input.guestPhone},
      ${input.checkIn}, ${input.checkOut}, ${input.guests}, ${input.nights}, ${input.totalPrice},
      'pending_payment', ${input.notes}, ${input.paymentExpiresAt}
    WHERE NOT EXISTS (
      SELECT 1 FROM bookings
      WHERE villa_id = ${input.villaId}
        AND (status = 'confirmed' OR (status = 'pending_payment' AND payment_expires_at > ${now}))
        AND check_in < ${input.checkOut}
        AND check_out > ${input.checkIn}
    )
    ${emailCap}
    RETURNING id
  `)
  if (!inserted) return null
  const booking = await db.select().from(bookings).where(eq(bookings.id, inserted.id)).get()
  if (!booking) {
    throw createError({ statusCode: 500, statusMessage: 'Gagal memuat reservasi yang baru dibuat' })
  }
  return booking
}

/**
 * Atomically transition an admin-managed booking status. Re-opening or
 * confirming a booking succeeds only when its previous status is unchanged
 * and (for active statuses) no other active booking overlaps the stay.
 */
export async function transitionBooking(
  db: AppDB,
  booking: Booking,
  status: BookingStatus,
): Promise<'updated' | 'conflict' | 'changed'> {
  const now = new Date().toISOString()
  let paymentExpiresAt = booking.paymentExpiresAt
  let paidAt = booking.paidAt
  if (status === 'pending_payment') {
    paymentExpiresAt = paymentDeadline()
    paidAt = null
  }
  if (status === 'confirmed' && !paidAt) paidAt = now

  const needsAvailability = status === 'confirmed' || status === 'pending_payment'
  const availabilityClause = needsAvailability
    ? sql`AND NOT EXISTS (
        SELECT 1 FROM bookings AS other
        WHERE other.villa_id = bookings.villa_id
          AND other.id <> bookings.id
          AND (other.status = 'confirmed' OR (other.status = 'pending_payment' AND other.payment_expires_at > ${now}))
          AND other.check_in < bookings.check_out
          AND other.check_out > bookings.check_in
      )`
    : sql``

  const result = await db.run(sql`
    UPDATE bookings
    SET status = ${status}, payment_expires_at = ${paymentExpiresAt}, paid_at = ${paidAt}
    WHERE id = ${booking.id}
      AND status = ${booking.status}
      ${availabilityClause}
  `)
  if ((result.meta?.changes ?? 0) > 0) return 'updated'

  if (needsAvailability) {
    const conflict = await findConflictingBooking(db, booking.villaId, booking.checkIn, booking.checkOut, booking.id)
    if (conflict) return 'conflict'
  }
  return 'changed'
}
