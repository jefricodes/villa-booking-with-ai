import type { Booking, Villa } from '../database/schema'

type VillaSummary = Pick<Villa, 'name' | 'slug' | 'pricePerNight'>

/**
 * Guest-safe booking shape for public endpoints.
 *
 * Whitelist only: never add guestEmail, guestPhone, notes, id, or internal
 * timestamps here. Admin endpoints return the full Drizzle row instead.
 */
interface SanitizedBooking {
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

export function sanitizeBookingForPublic(booking: SanitizableBooking): SanitizedBooking {
  const result: SanitizedBooking = {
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

export interface PublicConflict {
  checkIn: string
  checkOut: string
}

/**
 * FIX(security): only expose the blocked dates. The internal booking code must
 * never reach a public endpoint: /api/bookings/:code would then reveal the
 * other guest's reservation to anyone who probes availability.
 */
export function sanitizeConflictForPublic(
  conflict: { checkIn: string, checkOut: string } | null | undefined,
): PublicConflict | null {
  if (!conflict) return null
  return { checkIn: conflict.checkIn, checkOut: conflict.checkOut }
}
