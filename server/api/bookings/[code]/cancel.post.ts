import { eq } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { bookings } from '../../../database/schema'
import { cancelBookingIfPending, expireStaleBookings } from '../../../utils/bookings'
import { enforceRateLimit } from '../../../utils/rate-limit'
import { sanitizeBookingForPublic } from '../../../utils/sanitize'

export default defineEventHandler(async (event) => {
  const code = (getRouterParam(event, 'code') ?? '').toUpperCase()
  const db = useDB(event)
  await enforceRateLimit(event, db, 'booking-cancel', 20, 5 * 60 * 1000)
  await expireStaleBookings(db)

  const booking = await db.select().from(bookings).where(eq(bookings.code, code)).get()
  if (!booking) {
    throw createError({ statusCode: 404, statusMessage: 'Reservasi tidak ditemukan' })
  }
  if (booking.status !== 'pending_payment') {
    throw createError({ statusCode: 409, statusMessage: 'Hanya reservasi yang belum dibayar yang bisa dibatalkan sendiri' })
  }

  // Atomic guard: a concurrent payment can win between the SELECT above and
  // this UPDATE; in that case nothing is cancelled.
  const updated = await cancelBookingIfPending(db, booking.id)
  if (!updated) {
    throw createError({ statusCode: 409, statusMessage: 'Reservasi sudah berubah status dan tidak bisa dibatalkan' })
  }

  return sanitizeBookingForPublic(updated)
})
