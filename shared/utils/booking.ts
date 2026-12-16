export const BOOKING_STATUSES = ['pending_payment', 'confirmed', 'cancelled', 'expired'] as const
export type BookingStatus = (typeof BOOKING_STATUSES)[number]

export function isBookingStatus(value: unknown): value is BookingStatus {
  return typeof value === 'string' && (BOOKING_STATUSES as readonly string[]).includes(value)
}

export const PAYMENT_WINDOW_MINUTES = 15
export const PAYMENT_WINDOW_SECONDS = PAYMENT_WINDOW_MINUTES * 60
export const PAYMENT_WINDOW_MS = PAYMENT_WINDOW_SECONDS * 1000

/** Upper bound for a single stay, checked on the server and in the booking form. */
export const MAX_NIGHTS = 90
