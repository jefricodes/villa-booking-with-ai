import { eq } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { bookings, villas } from '../../../database/schema'
import { expireStaleBookings } from '../../../utils/bookings'
import { formatDateID, formatIDR } from '../../../utils/dates'
import { escapeTelegramHtml, notifyTelegram } from '../../../utils/telegram'

/**
 * Simulated payment: there is no payment gateway, the booking is simply
 * marked as paid and confirmed. Payment must happen within 15 minutes.
 */
export default defineEventHandler(async (event) => {
  const code = (getRouterParam(event, 'code') ?? '').toUpperCase()
  const db = useDB(event)
  await expireStaleBookings(db)

  const booking = await db.select().from(bookings).where(eq(bookings.code, code)).get()
  if (!booking) {
    throw createError({ statusCode: 404, statusMessage: 'Reservasi tidak ditemukan' })
  }
  if (booking.status === 'cancelled') {
    throw createError({ statusCode: 400, statusMessage: 'Reservasi sudah dibatalkan' })
  }
  if (booking.status === 'expired') {
    throw createError({
      statusCode: 410,
      statusMessage: 'Waktu pembayaran 15 menit sudah habis. Villa sudah dilepas, silakan pesan ulang.',
    })
  }
  if (booking.status === 'confirmed') {
    return booking
  }

  const updated = await db
    .update(bookings)
    .set({ status: 'confirmed', paidAt: new Date().toISOString() })
    .where(eq(bookings.id, booking.id))
    .returning()
    .get()

  const villa = await db.select().from(villas).where(eq(villas.id, booking.villaId)).get()

  await notifyTelegram(event, [
    '💳 <b>Pembayaran diterima</b>',
    `Kode: <code>${escapeTelegramHtml(updated.code)}</code>`,
    `Villa: ${escapeTelegramHtml(villa?.name ?? '-')}`,
    `Tamu: ${escapeTelegramHtml(updated.guestName)}`,
    `Menginap: ${formatDateID(updated.checkIn)} – ${formatDateID(updated.checkOut)}`,
    `Total: ${formatIDR(updated.totalPrice)}`,
    'Status: Terkonfirmasi ✅',
  ].join('\n'))

  return updated
})
