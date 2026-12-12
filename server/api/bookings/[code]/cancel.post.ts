import { and, eq } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { bookings } from '../../../database/schema'
import { expireStaleBookings } from '../../../utils/bookings'
import { publicBookingView } from '../../../utils/privacy'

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

  // Conditional write: if the guest paid (or the booking expired) between the
  // read above and this UPDATE, nothing is cancelled. The status is part of the
  // WHERE clause, so this can never undo a payment.
  const updated = await db
    .update(bookings)
    .set({ status: 'cancelled' })
    .where(and(eq(bookings.id, booking.id), eq(bookings.status, 'pending_payment')))
    .returning()
    .get()

  if (!updated) {
    const current = await db.select().from(bookings).where(eq(bookings.id, booking.id)).get()
    if (!current) {
      throw createError({ statusCode: 404, statusMessage: 'Reservasi tidak ditemukan' })
    }
    if (current.status === 'confirmed') {
      throw createError({
        statusCode: 409,
        statusMessage: 'Reservasi sudah dibayar dan tidak bisa dibatalkan sendiri. Hubungi admin.',
      })
    }
    if (current.status === 'expired') {
      throw createError({
        statusCode: 410,
        statusMessage: 'Reservasi sudah kedaluwarsa. Villa sudah dilepas, silakan pesan ulang.',
      })
    }
    throw createError({
      statusCode: 409,
      statusMessage: 'Status reservasi berubah. Muat ulang halaman lalu coba lagi.',
    })
  }

  return publicBookingView(updated)
})
