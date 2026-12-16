import { and, eq } from 'drizzle-orm'
import { createError, getQuery, getRouterParam } from 'h3'
import { villas } from '../../../database/schema'
import { findConflictingBooking } from '../../../utils/bookings'
import { sanitizeConflictForPublic } from '../../../utils/sanitize'
import { enforcePublicRateLimit } from '../../../utils/rate-limit'
import { isValidISODate, nightsBetween, todayISO } from '../../../../shared/utils/dates'
import { MAX_NIGHTS } from '../../../../shared/utils/booking'

export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'ID villa tidak valid' })
  }

  const query = getQuery(event)
  const checkIn = typeof query.checkIn === 'string' ? query.checkIn : undefined
  const checkOut = typeof query.checkOut === 'string' ? query.checkOut : undefined

  const db = useDB(event)
  await enforcePublicRateLimit(event, db, 'availability', 120, 60_000)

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
  const nights = nightsBetween(checkIn, checkOut)
  if (nights < 1) {
    throw createError({ statusCode: 400, statusMessage: 'Tanggal check-out harus setelah check-in' })
  }
  if (nights > MAX_NIGHTS) {
    throw createError({ statusCode: 400, statusMessage: `Maksimal menginap ${MAX_NIGHTS} malam` })
  }
  if (checkIn < todayISO()) {
    throw createError({ statusCode: 400, statusMessage: 'Tanggal check-in tidak boleh di masa lalu' })
  }

  const conflict = await findConflictingBooking(db, id, checkIn, checkOut)
  return { available: !conflict, conflict: sanitizeConflictForPublic(conflict) }
})
