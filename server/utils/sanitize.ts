import type { Booking, Villa } from '../database/schema'

type VillaSummary = Pick<Villa, 'name' | 'slug' | 'pricePerNight'>

/**
 * Guest-safe booking shape for public endpoints.
 *
 * Whitelist only: never add guestEmail, guestPhone, notes, id, or internal
 * timestamps here. Admin endpoints return the full Drizzle row instead.
 */
export interface PublicBooking {
  code: string
  status: string
  checkIn: string
  checkOut: string
  guests: number
  nights: number
  totalPrice: number
  paymentExpiresAt: string | null
  paidAt: string | null
  createdAt: string | null
  villa?: VillaSummary
}

type SanitizableBooking = Pick<
  Booking,
  | 'code'
  | 'status'
  | 'checkIn'
  | 'checkOut'
  | 'guests'
  | 'nights'
  | 'totalPrice'
  | 'paymentExpiresAt'
  | 'paidAt'
  | 'createdAt'
> & {
  villa?: VillaSummary | null
}

export function sanitizeBookingForPublic(booking: SanitizableBooking): PublicBooking {
  const result: PublicBooking = {
    code: booking.code,
    status: booking.status,
    checkIn: booking.checkIn,
    checkOut: booking.checkOut,
    guests: booking.guests,
    nights: booking.nights,
    totalPrice: booking.totalPrice,
    paymentExpiresAt: booking.paymentExpiresAt ?? null,
    paidAt: booking.paidAt ?? null,
    createdAt: booking.createdAt ?? null,
  }
  if (booking.villa) {
    result.villa = {
      name: booking.villa.name,
      slug: booking.villa.slug,
      pricePerNight: booking.villa.pricePerNight,
    }
  }
  return result
}

/** Overlap conflicts only need to tell the guest which dates are taken. */
export function sanitizeConflictForPublic(
  conflict: { code: string, checkIn: string, checkOut: string } | null | undefined,
): { code: string, checkIn: string, checkOut: string } | null {
  if (!conflict) return null
  return { code: conflict.code, checkIn: conflict.checkIn, checkOut: conflict.checkOut }
}
