import { eq } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { bookings } from '../../../database/schema'
import { expireStaleBookings } from '../../../utils/bookings'

export default defineEventHandler(async (event) => {
  const code = (getRouterParam(event, 'code') ?? '').toUpperCase()
  const db = useDB(event)
  await expireStaleBookings(db)

  const booking = await db.select().from(bookings).where(eq(bookings.code, code)).get()
  if (!booking) {
    throw createError({ statusCode: 404, statusMessage: 'Reservasi tidak ditemukan' })
  }
  if (booking.status !== 'pending_payment') {
    throw createError({ statusCode: 400, statusMessage: 'Hanya reservasi yang belum dibayar yang bisa dibatalkan sendiri' })
  }

  return db
    .update(bookings)
    .set({ status: 'cancelled' })
    .where(eq(bookings.id, booking.id))
    .returning()
    .get()
})
