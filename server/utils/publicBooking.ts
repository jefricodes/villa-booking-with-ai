import type { Booking, Villa } from '../database/schema'
import type { PublicBooking } from '../../shared/types/api'

export function maskEmail(email: string): string {
  const at = email.indexOf('@')
  if (at <= 0) return '***'
  const local = email.slice(0, at)
  const domain = email.slice(at)
  return `${local.slice(0, 2)}***${domain}`
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  const visible = digits.slice(-4)
  return visible ? `•••• ${visible}` : '••••'
}

export function toPublicBooking(
  booking: Booking,
  villa: Pick<Villa, 'id' | 'slug' | 'name' | 'pricePerNight'>,
): PublicBooking {
  return {
    code: booking.code,
    villaId: booking.villaId,
    guestName: booking.guestName,
    guestEmail: maskEmail(booking.guestEmail),
    guestPhone: maskPhone(booking.guestPhone),
    checkIn: booking.checkIn,
    checkOut: booking.checkOut,
    guests: booking.guests,
    nights: booking.nights,
    totalPrice: booking.totalPrice,
    status: booking.status,
    createdAt: booking.createdAt,
    paymentExpiresAt: booking.paymentExpiresAt,
    paidAt: booking.paidAt,
    villa: {
      id: villa.id,
      slug: villa.slug,
      name: villa.name,
      pricePerNight: villa.pricePerNight,
    },
  }
}
