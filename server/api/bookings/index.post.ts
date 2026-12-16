import { and, eq } from 'drizzle-orm'
import { createError, readBody } from 'h3'
import { z } from 'zod'
import { villas } from '../../database/schema'
import type { Booking } from '../../database/schema'
import { findConflictingBooking, generateBookingCode, insertBookingIfAvailable, paymentDeadline, STATUS_LABELS } from '../../utils/bookings'
import { formatDateID, formatIDR, isValidISODate, nightsBetween, todayISO } from '../../../shared/utils/dates'
import { MAX_NIGHTS } from '../../../shared/utils/booking'
import { escapeTelegramHtml, scheduleTelegramNotification } from '../../utils/telegram'
import { parseInput } from '../../utils/validation'
import { toPublicBooking } from '../../utils/publicBooking'
import { enforceRateLimit } from '../../utils/rateLimit'

const bookingInput = z.object({
  villaId: z.coerce.number().int().positive(),
  guestName: z.string().trim().min(2).max(100),
  guestEmail: z.string().trim().email().max(150),
  guestPhone: z.string().trim().min(6).max(30),
  checkIn: z.string().trim(),
  checkOut: z.string().trim(),
  guests: z.coerce.number().int().min(1).max(20),
  notes: z.string().trim().max(500).optional(),
})

const CODE_ATTEMPTS = 5
const MAX_ACTIVE_PENDING_PER_EMAIL = 2

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && error !== null && 'message' in error) return String(error.message)
  return String(error)
}

function isDuplicateCodeError(error: unknown): boolean {
  const message = errorText(error)
  return /unique constraint failed/i.test(message) && /bookings\.code/i.test(message)
}

export default defineEventHandler(async (event) => {
  const data = parseInput(bookingInput, await readBody(event))

  if (!isValidISODate(data.checkIn) || !isValidISODate(data.checkOut)) {
    throw createError({ statusCode: 400, statusMessage: 'Format tanggal tidak valid' })
  }
  const nights = nightsBetween(data.checkIn, data.checkOut)
  if (nights < 1) {
    throw createError({ statusCode: 400, statusMessage: 'Tanggal check-out harus setelah check-in' })
  }
  if (nights > MAX_NIGHTS) {
    throw createError({ statusCode: 400, statusMessage: `Maksimal menginap ${MAX_NIGHTS} malam` })
  }
  if (data.checkIn < todayISO()) {
    throw createError({ statusCode: 400, statusMessage: 'Tanggal check-in tidak boleh di masa lalu' })
  }

  const db = useDB(event)
  await enforceRateLimit(event, db, 'booking-create', 10, 600)

  const villa = await db
    .select()
    .from(villas)
    .where(and(eq(villas.id, data.villaId), eq(villas.active, true)))
    .get()

  if (!villa) {
    throw createError({ statusCode: 404, statusMessage: 'Villa tidak ditemukan' })
  }
  if (data.guests > villa.capacity) {
    throw createError({ statusCode: 400, statusMessage: `Villa ini maksimal ${villa.capacity} tamu` })
  }

  const totalPrice = nights * villa.pricePerNight

  let booking: Booking | undefined
  let dateConflict = false
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    try {
      const inserted = await insertBookingIfAvailable(db, {
        code: generateBookingCode(),
        villaId: villa.id,
        guestName: data.guestName,
        guestEmail: data.guestEmail,
        guestPhone: data.guestPhone,
        checkIn: data.checkIn,
        checkOut: data.checkOut,
        guests: data.guests,
        nights,
        totalPrice,
        notes: data.notes || null,
        paymentExpiresAt: paymentDeadline(),
      }, { maxActivePendingPerEmail: MAX_ACTIVE_PENDING_PER_EMAIL })
      if (!inserted) {
        dateConflict = true
        break
      }
      booking = inserted
      break
    }
    catch (error) {
      // A random code collision is rare but should not surface as a 500.
      if (attempt < CODE_ATTEMPTS - 1 && isDuplicateCodeError(error)) continue
      throw error
    }
  }

  if (dateConflict) {
    const conflict = await findConflictingBooking(db, villa.id, data.checkIn, data.checkOut)
    if (conflict) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Tanggal yang dipilih sudah dibooking. Silakan pilih tanggal lain.',
      })
    }
    throw createError({
      statusCode: 429,
      statusMessage: 'Masih ada reservasi menunggu pembayaran untuk email ini. Selesaikan atau batalkan dulu.',
    })
  }
  if (!booking) {
    throw createError({ statusCode: 500, statusMessage: 'Gagal membuat kode reservasi. Silakan coba lagi.' })
  }

  scheduleTelegramNotification(event, [
    '🏝️ <b>Reservasi baru masuk</b>',
    `Kode: <code>${escapeTelegramHtml(booking.code)}</code>`,
    `Villa: ${escapeTelegramHtml(villa.name)}`,
    `Tamu: ${escapeTelegramHtml(booking.guestName)} (${booking.guests} orang)`,
    `Check-in: ${formatDateID(booking.checkIn)}`,
    `Check-out: ${formatDateID(booking.checkOut)} (${booking.nights} malam)`,
    `Total: ${formatIDR(booking.totalPrice)}`,
    `Status: ${STATUS_LABELS[booking.status] ?? booking.status}`,
  ].join('\n'))

  return toPublicBooking(booking, villa)
})
