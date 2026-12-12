import { and, eq } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { bookings, villas } from '../../../database/schema'
import { expireStaleBookings } from '../../../utils/bookings'
import { formatDateID, formatIDR } from '../../../utils/dates'
import { publicBookingView } from '../../../utils/privacy'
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
    return publicBookingView(booking)
  }

  // Conditional write: the status is part of the WHERE clause, so a booking
  // that was cancelled (or expired) between the read above and this UPDATE can
  // never be flipped back to confirmed by a stale retry.
  const updated = await db
    .update(bookings)
    .set({ status: 'confirmed', paidAt: new Date().toISOString() })
    .where(and(eq(bookings.id, booking.id), eq(bookings.status, 'pending_payment')))
    .returning()
    .get()

  if (!updated) {
    // Another request won the race or changed the state: report the truth.
    const current = await db.select().from(bookings).where(eq(bookings.id, booking.id)).get()
    if (!current) {
      throw createError({ statusCode: 404, statusMessage: 'Reservasi tidak ditemukan' })
    }
    if (current.status === 'confirmed') return publicBookingView(current)
    if (current.status === 'cancelled') {
      throw createError({ statusCode: 400, statusMessage: 'Reservasi sudah dibatalkan' })
    }
    if (current.status === 'expired') {
      throw createError({
        statusCode: 410,
        statusMessage: 'Waktu pembayaran 15 menit sudah habis. Villa sudah dilepas, silakan pesan ulang.',
      })
    }
    throw createError({
      statusCode: 409,
      statusMessage: 'Status reservasi berubah. Muat ulang halaman lalu coba lagi.',
    })
  }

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

  return publicBookingView(updated)
})
