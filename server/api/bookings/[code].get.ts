import { eq } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { bookings, villas } from '../../database/schema'
import { expireStaleBookingsIfDue } from '../../utils/bookings'
import { enforcePublicRateLimit } from '../../utils/rateLimit'
import { toPublicBooking } from '../../utils/publicBooking'

export default defineEventHandler(async (event) => {
  const code = (getRouterParam(event, 'code') ?? '').toUpperCase()
  const db = useDB(event)
  await enforcePublicRateLimit(event, db, 'booking-read', 120, 60)
  await expireStaleBookingsIfDue(db)

  const row = await db
    .select({ booking: bookings, villa: villas })
    .from(bookings)
    .innerJoin(villas, eq(bookings.villaId, villas.id))
    .where(eq(bookings.code, code))
    .get()

  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Reservasi tidak ditemukan' })
  }

  // The expiry sweep is throttled; never report a past-deadline pending
  // booking as still payable when its deadline has already passed.
  const nowIso = new Date().toISOString()
  const effective = row.booking.status === 'pending_payment'
    && (!row.booking.paymentExpiresAt || row.booking.paymentExpiresAt <= nowIso)
    ? { ...row.booking, status: 'expired' as const }
    : row.booking
  return toPublicBooking(effective, row.villa)
})
