import { and, eq } from 'drizzle-orm'
import { createError, getQuery, getRouterParam } from 'h3'
import { villas } from '../../../database/schema'
import { findConflictingBooking } from '../../../utils/bookings'
import { isValidISODate, nightsBetween } from '../../../utils/dates'

export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'ID villa tidak valid' })
  }

  const query = getQuery(event)
  const checkIn = typeof query.checkIn === 'string' ? query.checkIn : undefined
  const checkOut = typeof query.checkOut === 'string' ? query.checkOut : undefined

  const db = useDB(event)
  const villa = await db
    .select()
    .from(villas)
    .where(and(eq(villas.id, id), eq(villas.active, true)))
    .get()
  if (!villa) {
    throw createError({ statusCode: 404, statusMessage: 'Villa tidak ditemukan' })
  }

  if (!checkIn && !checkOut) {
    return { available: null, conflict: null }
  }

  if (!isValidISODate(checkIn) || !isValidISODate(checkOut)) {
    throw createError({ statusCode: 400, statusMessage: 'Format tanggal tidak valid' })
  }
  if (nightsBetween(checkIn, checkOut) < 1) {
    throw createError({ statusCode: 400, statusMessage: 'Tanggal check-out harus setelah check-in' })
  }

  const conflict = await findConflictingBooking(db, id, checkIn, checkOut)
  // Only report availability and the blocked dates. Returning the conflicting
  // booking (which includes its code) would leak another guest's reference.
  return {
    available: !conflict,
    conflict: conflict ? { checkIn: conflict.checkIn, checkOut: conflict.checkOut } : null,
  }
})
