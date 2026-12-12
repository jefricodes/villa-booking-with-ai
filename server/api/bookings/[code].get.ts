import { eq } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { bookings, villas } from '../../database/schema'
import { expireStaleBookings } from '../../utils/bookings'
import { publicBookingView } from '../../utils/privacy'

export default defineEventHandler(async (event) => {
  const code = (getRouterParam(event, 'code') ?? '').toUpperCase()
  const db = useDB(event)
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

  // The code is a bearer secret: never return full guest contact details or
  // free-text notes to whoever holds it.
  return { ...publicBookingView(row.booking), villa: row.villa }
})
