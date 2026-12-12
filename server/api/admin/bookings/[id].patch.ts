import { eq } from 'drizzle-orm'
import { createError, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { bookings } from '../../../database/schema'
import { requireAdmin } from '../../../utils/auth'
import { BOOKING_STATUSES, bookingWriteFailure, findConflictingBooking, paymentDeadline } from '../../../utils/bookings'
import { parseInput } from '../../../utils/validation'

const updateInput = z.object({
  status: z.enum(BOOKING_STATUSES),
})

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'ID reservasi tidak valid' })
  }

  const { status } = parseInput(updateInput, await readBody(event))
  const db = useDB(event)

  const booking = await db.select().from(bookings).where(eq(bookings.id, id)).get()
  if (!booking) {
    throw createError({ statusCode: 404, statusMessage: 'Reservasi tidak ditemukan' })
  }

  // Re-opening or confirming a booking must not collide with an existing stay.
  // The pre-check produces a helpful message; the database trigger is what
  // actually rejects the UPDATE if another admin confirms concurrently.
  if (status === 'confirmed' || status === 'pending_payment') {
    const conflict = await findConflictingBooking(db, booking.villaId, booking.checkIn, booking.checkOut, booking.id)
    if (conflict) {
      throw createError({
        statusCode: 409,
        statusMessage: `Tanggal sudah dipakai reservasi ${conflict.code}`,
      })
    }
  }

  const patch: { status: typeof status, paymentExpiresAt?: string | null, paidAt?: string | null } = { status }
  if (status === 'pending_payment') {
    // Re-opening gives the guest a fresh 15-minute payment window and clears
    // an earlier payment timestamp so the timeline stays truthful.
    patch.paymentExpiresAt = paymentDeadline()
    patch.paidAt = null
  }
  if (status === 'confirmed' && !booking.paidAt) {
    patch.paidAt = new Date().toISOString()
  }

  try {
    return await db
      .update(bookings)
      .set(patch)
      .where(eq(bookings.id, id))
      .returning()
      .get()
  }
  catch (error) {
    const failure = bookingWriteFailure(error)
    if (failure === 'overlap') {
      throw createError({
        statusCode: 409,
        statusMessage: 'Tanggal sudah dipakai reservasi lain. Muat ulang data lalu pilih tanggal/keputusan lain.',
      })
    }
    throw error
  }
})
