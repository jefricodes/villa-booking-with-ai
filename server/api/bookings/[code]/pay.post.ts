import { and, eq, gt } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { bookings, villas } from '../../../database/schema'
import { expireStaleBookings } from '../../../utils/bookings'
import { formatDateID, formatIDR } from '../../../../shared/utils/dates'
import { escapeTelegramHtml, scheduleTelegramNotification } from '../../../utils/telegram'
import { enforceRateLimit } from '../../../utils/rateLimit'
import { toPublicBooking } from '../../../utils/publicBooking'

/**
 * Simulated payment: there is no payment gateway, the booking is simply
 * marked as paid and confirmed. Payment must happen within 15 minutes.
 */
export default defineEventHandler(async (event) => {
  const code = (getRouterParam(event, 'code') ?? '').toUpperCase()
  const db = useDB(event)
  await enforceRateLimit(event, db, 'booking-pay', 20, 300)

  const nowIso = new Date().toISOString()
  const updated = await db
    .update(bookings)
    .set({ status: 'confirmed', paidAt: nowIso })
    .where(and(
      eq(bookings.code, code),
      eq(bookings.status, 'pending_payment'),
      gt(bookings.paymentExpiresAt, nowIso),
    ))
    .returning()
    .get()

  if (!updated) {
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
    if (row.booking.status === 'confirmed') {
      return toPublicBooking(row.booking, row.villa)
    }
    if (row.booking.status === 'cancelled') {
      throw createError({ statusCode: 400, statusMessage: 'Reservasi sudah dibatalkan' })
    }
    if (row.booking.status === 'expired') {
      throw createError({
        statusCode: 410,
        statusMessage: 'Waktu pembayaran 15 menit sudah habis. Villa sudah dilepas, silakan pesan ulang.',
      })
    }
    throw createError({ statusCode: 409, statusMessage: 'Status reservasi berubah. Silakan muat ulang.' })
  }

  const row = await db
    .select({ booking: bookings, villa: villas })
    .from(bookings)
    .innerJoin(villas, eq(bookings.villaId, villas.id))
    .where(eq(bookings.id, updated.id))
    .get()
  if (!row) {
    throw createError({ statusCode: 500, statusMessage: 'Reservasi tidak ditemukan setelah pembayaran' })
  }

  scheduleTelegramNotification(event, [
    '💳 <b>Pembayaran diterima</b>',
    `Kode: <code>${escapeTelegramHtml(updated.code)}</code>`,
    `Villa: ${escapeTelegramHtml(row.villa.name)}`,
    `Tamu: ${escapeTelegramHtml(updated.guestName)}`,
    `Menginap: ${formatDateID(updated.checkIn)} – ${formatDateID(updated.checkOut)}`,
    `Total: ${formatIDR(updated.totalPrice)}`,
    'Status: Terkonfirmasi ✅',
  ].join('\n'))

  return toPublicBooking(row.booking, row.villa)
})
