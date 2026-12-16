import { eq } from 'drizzle-orm'
import { createError, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { bookings } from '../../../database/schema'
import { requireAdmin } from '../../../utils/auth'
import { findConflictingBooking, transitionBooking } from '../../../utils/bookings'
import { parseInput } from '../../../utils/validation'
import { BOOKING_STATUSES } from '../../../../shared/utils/booking'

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

  // Atomic transition: checks the previous status and stay availability in
  // the same statement as the update so concurrent bookings cannot slip in.
  const result = await transitionBooking(db, booking, status)
  if (result === 'conflict') {
    const conflict = await findConflictingBooking(db, booking.villaId, booking.checkIn, booking.checkOut, booking.id)
    throw createError({
      statusCode: 409,
      statusMessage: `Tanggal sudah dipakai reservasi ${conflict?.code ?? 'lain'}`,
    })
  }
  if (result === 'changed') {
    throw createError({ statusCode: 409, statusMessage: 'Reservasi sudah berubah. Muat ulang halaman.' })
  }

  const updated = await db.select().from(bookings).where(eq(bookings.id, id)).get()
  if (!updated) {
    throw createError({ statusCode: 404, statusMessage: 'Reservasi tidak ditemukan' })
  }
  return updated
})
