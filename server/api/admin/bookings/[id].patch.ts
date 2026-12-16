import { eq } from 'drizzle-orm'
import { createError, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { bookings } from '../../../database/schema'
import { requireAdmin } from '../../../utils/auth'
import { findConflictingBooking, paymentDeadline, updateBookingStatusAtomically } from '../../../utils/bookings'
import { BOOKING_STATUSES, type BookingStatus } from '../../../../shared/utils/booking'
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

  const patch: { status: BookingStatus, paymentExpiresAt?: string | null, paidAt?: string | null } = { status }
  if (status === 'pending_payment') {
    // Re-opening gives the guest a fresh 15-minute payment window and clears
    // an earlier payment timestamp so the timeline stays truthful.
    patch.paymentExpiresAt = paymentDeadline()
    patch.paidAt = null
  }
  const now = new Date().toISOString()
  if (status === 'confirmed' && !booking.paidAt) {
    patch.paidAt = now
  }

  // Status guard, fresh-payment-window guard, and overlap check are one atomic
  // UPDATE so concurrent admin reopens cannot create overlapping active stays.
  const updated = await updateBookingStatusAtomically(db, {
    id,
    fromStatus: booking.status as BookingStatus,
    patch,
    requireFreshPending: status === 'confirmed',
    rejectOverlap: status === 'confirmed' || status === 'pending_payment',
    now,
  })

  if (!updated) {
    if (status === 'confirmed' || status === 'pending_payment') {
      const conflict = await findConflictingBooking(db, booking.villaId, booking.checkIn, booking.checkOut, booking.id)
      if (conflict) {
        throw createError({
          statusCode: 409,
          statusMessage: `Tanggal sudah dipakai reservasi ${conflict.code}`,
        })
      }
    }
    if (status === 'confirmed') {
      throw createError({
        statusCode: 409,
        statusMessage: 'Reservasi hanya bisa dikonfirmasi dari status menunggu pembayaran yang belum kedaluwarsa',
      })
    }
    throw createError({
      statusCode: 409,
      statusMessage: 'Reservasi sudah berubah status. Muat ulang lalu coba lagi.',
    })
  }
  return updated
})
