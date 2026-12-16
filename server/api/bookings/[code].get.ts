import { eq } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { bookings, villas } from '../../database/schema'
import { expireStaleBookings } from '../../utils/bookings'
import { enforcePublicRateLimit } from '../../utils/rate-limit'
import { sanitizeBookingForPublic } from '../../utils/sanitize'

export default defineEventHandler(async (event) => {
  const code = (getRouterParam(event, 'code') ?? '').toUpperCase()
  const db = useDB(event)
  await enforcePublicRateLimit(event, db, 'booking-read', 120, 60_000)
  await expireStaleBookings(db)

  const row = await db
    .select({ booking: bookings, villa: villas })
    .from(bookings)
    .innerJoin(villas, eq(bookings.villaId, villas.id))
    .where(eq(bookings.code, code))
    .get()

  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Reservasi tidak ditemukan' })
  }

  return sanitizeBookingForPublic({ ...row.booking, villa: row.villa })
})
