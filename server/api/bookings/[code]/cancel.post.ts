import { and, eq } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { bookings, villas } from '../../../database/schema'
import { expireStaleBookings } from '../../../utils/bookings'
import { enforceRateLimit } from '../../../utils/rateLimit'
import { toPublicBooking } from '../../../utils/publicBooking'

export default defineEventHandler(async (event) => {
  const code = (getRouterParam(event, 'code') ?? '').toUpperCase()
  const db = useDB(event)
  await enforceRateLimit(event, db, 'booking-cancel', 20, 300)
  await expireStaleBookings(db)

  const updated = await db
    .update(bookings)
    .set({ status: 'cancelled' })
    .where(and(eq(bookings.code, code), eq(bookings.status, 'pending_payment')))
    .returning()
    .get()

  if (!updated) {
    const existing = await db.select().from(bookings).where(eq(bookings.code, code)).get()
    if (!existing) {
      throw createError({ statusCode: 404, statusMessage: 'Reservasi tidak ditemukan' })
    }
    if (existing.status === 'confirmed') {
      throw createError({ statusCode: 400, statusMessage: 'Reservasi sudah dibayar dan tidak bisa dibatalkan sendiri' })
    }
    throw createError({ statusCode: 400, statusMessage: 'Hanya reservasi yang belum dibayar yang bisa dibatalkan sendiri' })
  }

  const villa = await db
    .select({ id: villas.id, slug: villas.slug, name: villas.name, pricePerNight: villas.pricePerNight })
    .from(villas)
    .where(eq(villas.id, updated.villaId))
    .get()
  if (!villa) {
    throw createError({ statusCode: 500, statusMessage: 'Villa tidak ditemukan' })
  }

  return toPublicBooking(updated, villa)
})
