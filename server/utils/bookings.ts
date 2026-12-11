import { and, eq, gt, isNull, lt, lte, ne, or } from 'drizzle-orm'
import type { AppDB } from './db'
import { bookings } from '../database/schema'

export const PAYMENT_WINDOW_MINUTES = 15
export const PAYMENT_WINDOW_MS = PAYMENT_WINDOW_MINUTES * 60 * 1000

export const BOOKING_STATUSES = ['pending_payment', 'confirmed', 'cancelled', 'expired'] as const
export type BookingStatus = (typeof BOOKING_STATUSES)[number]

export const STATUS_LABELS: Record<BookingStatus, string> = {
  pending_payment: 'Menunggu pembayaran',
  confirmed: 'Terkonfirmasi',
  cancelled: 'Dibatalkan',
  expired: 'Kedaluwarsa',
}

export function generateBookingCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(6))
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
