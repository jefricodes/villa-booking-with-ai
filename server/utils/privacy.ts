export interface UserRecord {
  id: string
  name: string
  email: string
  phone?: string
  passwordHash: string
  role: string
}

/** Strip credential fields before a user record leaves the server. */
export function sanitizeUserOutput(user: UserRecord) {
  const { passwordHash, ...safeUser } = user
  return safeUser
}

/**
 * Keep only the first character of the local part: `budi@example.com` becomes
 * `b***@example.com`. Deliberately aggressive: the domain is useful for support
 * ("is this the right email?"), the local part is not.
 */
export function maskEmail(email: string): string {
  const [name, domain] = email.split('@')
  if (!name || !domain) return '***'
  // Keep the length of the local part (harder to guess) but never fewer than
  // three stars, so even a one-letter address is not almost fully visible.
  return `${name.slice(0, 1)}${'*'.repeat(Math.max(name.length - 1, 3))}@${domain}`
}

/** Keep the prefix and last three digits: `081234567890` -> `0812*****890`. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\s+/g, '')
  if (digits.length < 7) return '***'
  return `${digits.slice(0, 4)}*****${digits.slice(-3)}`
}

export interface PublicBookingInput {
  id: number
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
  status: string
  createdAt: string
  paymentExpiresAt?: string | null
  paidAt?: string | null
}

/**
 * Allowlist serializer for anything reachable with only a booking code.
 *
 * The booking code is a bearer secret, so a guest holding it must never see
 * another guest's full contact details or free-text notes. Only the fields
 * listed here are copied; a column added by a future migration cannot leak by
 * accident.
 */
export function publicBookingView(booking: PublicBookingInput) {
  return {
    id: booking.id,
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
    paymentExpiresAt: booking.paymentExpiresAt ?? null,
    paidAt: booking.paidAt ?? null,
  }
}
