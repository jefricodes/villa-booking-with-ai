import { eq } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { bookings, villas } from '../../../database/schema'
import { confirmBookingIfPending, expireStaleBookings } from '../../../utils/bookings'
import { formatDateID, formatIDR } from '../../../utils/dates'
import { escapeTelegramHtml, notifyTelegramInBackground } from '../../../utils/telegram'
import { sanitizeBookingForPublic } from '../../../utils/sanitize'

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

  // FIX(api-shape): resolve the villa once so every branch (including the
  // idempotent "already confirmed" path) returns the same shape as the GET.
  const villa = await db.select().from(villas).where(eq(villas.id, booking.villaId)).get()

  if (booking.status === 'cancelled') {
    throw createError({ statusCode: 409, statusMessage: 'Reservasi sudah dibatalkan dan tidak bisa dikonfirmasi' })
  }
  if (booking.status === 'expired') {
    throw createError({
      statusCode: 409,
      statusMessage: 'Waktu pembayaran 15 menit sudah habis. Villa sudah dilepas, silakan pesan ulang.',
    })
  }
  if (booking.status === 'confirmed') {
    return sanitizeBookingForPublic({ ...booking, villa })
  }

  // Atomic guard: only a still-pending, not-yet-expired booking can be
  // confirmed. A stale request that lost the race gets null here.
  const updated = await confirmBookingIfPending(db, booking.id)
  if (!updated) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Reservasi tidak bisa dikonfirmasi karena sudah kedaluwarsa atau dibatalkan',
    })
  }

  // FIX(perf): don't block the payment response on Telegram.
  notifyTelegramInBackground(event, [
    '💳 <b>Pembayaran diterima</b>',
    `Kode: <code>${escapeTelegramHtml(updated.code)}</code>`,
    `Villa: ${escapeTelegramHtml(villa?.name ?? '-')}`,
    `Tamu: ${escapeTelegramHtml(updated.guestName)}`,
    `Menginap: ${formatDateID(updated.checkIn)} – ${formatDateID(updated.checkOut)}`,
    `Total: ${formatIDR(updated.totalPrice)}`,
    'Status: Terkonfirmasi ✅',
  ].join('\n'))

  return sanitizeBookingForPublic({ ...updated, villa })
})
