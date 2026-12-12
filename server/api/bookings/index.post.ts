import { and, eq } from 'drizzle-orm'
import { createError, readBody, setResponseStatus } from 'h3'
import { z } from 'zod'
import { bookings, villas } from '../../database/schema'
import { findConflictingBooking, bookingWriteFailure, generateBookingCode, paymentDeadline, STATUS_LABELS } from '../../utils/bookings'
import { formatDateID, formatIDR, isValidISODate, nightsBetween, todayISO } from '../../utils/dates'
import { escapeTelegramHtml, notifyTelegram } from '../../utils/telegram'
import { parseInput } from '../../utils/validation'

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

function isDuplicateCodeError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String((error as any)?.message ?? error)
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
  if (data.checkIn < todayISO()) {
    throw createError({ statusCode: 400, statusMessage: 'Tanggal check-in tidak boleh di masa lalu' })
  }

  const db = useDB(event)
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

  // Cheap pre-check so the common case gets an immediate 409 with the dates.
  // It is NOT the guard against double booking: the INSERT itself is protected
  // by the database triggers (10002_booking_overlap_guard.sql), which evaluate
  // the overlap as part of the same write. That is what makes two simultaneous
  // requests safe.
  const conflict = await findConflictingBooking(db, villa.id, data.checkIn, data.checkOut)
  if (conflict) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Tanggal yang dipilih sudah dibooking. Silakan pilih tanggal lain.',
      // Never expose the other guest's booking code; dates are enough.
      data: { conflict: { checkIn: conflict.checkIn, checkOut: conflict.checkOut } },
    })
  }

  const totalPrice = nights * villa.pricePerNight

  let booking: typeof bookings.$inferSelect | undefined
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    try {
      booking = await db
        .insert(bookings)
        .values({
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
          status: 'pending_payment',
          paymentExpiresAt: paymentDeadline(),
        })
        .returning()
        .get()
      break
    }
    catch (error) {
      const failure = bookingWriteFailure(error)

      // The trigger rejected the write because someone else booked these dates
      // between our pre-check and this INSERT. Nothing was stored.
      if (failure === 'overlap') {
        const winner = await findConflictingBooking(db, villa.id, data.checkIn, data.checkOut)
        throw createError({
          statusCode: 409,
          statusMessage: 'Tanggal yang dipilih baru saja dibooking orang lain. Silakan pilih tanggal lain.',
          data: winner ? { conflict: { checkIn: winner.checkIn, checkOut: winner.checkOut } } : undefined,
        })
      }
      if (failure === 'invalid_range') {
        throw createError({ statusCode: 400, statusMessage: 'Tanggal check-out harus setelah check-in' })
      }

      // A random code collision is rare but should not surface as a 500.
      if (attempt < CODE_ATTEMPTS - 1 && isDuplicateCodeError(error)) continue
      throw error
    }
  }

  if (!booking) {
    throw createError({ statusCode: 500, statusMessage: 'Gagal membuat kode reservasi. Silakan coba lagi.' })
  }

  await notifyTelegram(event, [
    '🏝️ <b>Reservasi baru masuk</b>',
    `Kode: <code>${escapeTelegramHtml(booking.code)}</code>`,
    `Villa: ${escapeTelegramHtml(villa.name)}`,
    `Tamu: ${escapeTelegramHtml(booking.guestName)} (${booking.guests} orang)`,
    `Check-in: ${formatDateID(booking.checkIn)}`,
    `Check-out: ${formatDateID(booking.checkOut)} (${booking.nights} malam)`,
    `Total: ${formatIDR(booking.totalPrice)}`,
    `Status: ${STATUS_LABELS[booking.status as keyof typeof STATUS_LABELS] ?? booking.status}`,
  ].join('\n'))

  // The client only needs the code to continue to the payment page. Do not
  // echo guest PII back in the response.
  setResponseStatus(event, 201)
  return { code: booking.code }
})
