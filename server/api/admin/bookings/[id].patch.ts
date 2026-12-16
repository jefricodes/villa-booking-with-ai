import { and, eq, gt } from 'drizzle-orm'
import { createError, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { bookings } from '../../../database/schema'
import { requireAdmin } from '../../../utils/auth'
import { findConflictingBooking, paymentDeadline } from '../../../utils/bookings'
import { BOOKING_STATUSES } from '../../../../shared/utils/booking'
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
  const now = new Date().toISOString()
  if (status === 'confirmed' && !booking.paidAt) {
    patch.paidAt = now
  }

  if (status === 'confirmed') {
    // Atomic transition guard: a booking can only be confirmed from a live
    // pending_payment window. Expired/cancelled rows match nothing, so a
    // stale admin request can never overwrite a terminal status.
    const updated = await db
      .update(bookings)
      .set(patch)
      .where(and(
        eq(bookings.id, id),
        eq(bookings.status, 'pending_payment'),
        gt(bookings.paymentExpiresAt, now),
      ))
      .returning()
      .get()
    if (!updated) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Reservasi hanya bisa dikonfirmasi dari status menunggu pembayaran yang belum kedaluwarsa',
      })
    }
    return updated
  }

  // FIX(race): guard the transition on the status we read above. A request that
  // lost a race (guest paid/cancelled, another admin acted) matches nothing and
  // gets a 409 instead of silently overwriting the newer state.
  const updated = await db
    .update(bookings)
    .set(patch)
    .where(and(eq(bookings.id, id), eq(bookings.status, booking.status)))
    .returning()
    .get()
  if (!updated) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Reservasi sudah berubah status. Muat ulang lalu coba lagi.',
    })
  }
  return updated
})
