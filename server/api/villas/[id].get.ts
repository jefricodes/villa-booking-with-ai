import { and, eq, gt, gte, or } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { bookings, villas } from '../../database/schema'
import { todayISO } from '../../utils/dates'
import { attachVillaImages } from '../../utils/images'

export default defineEventHandler(async (event) => {
  const idOrSlug = getRouterParam(event, 'id') ?? ''
  const db = useDB(event)

  const villa = await db
    .select()
    .from(villas)
    .where(and(
      /^\d+$/.test(idOrSlug) ? eq(villas.id, Number(idOrSlug)) : eq(villas.slug, idOrSlug),
      eq(villas.active, true),
    ))
    .get()

  if (!villa) {
    throw createError({ statusCode: 404, statusMessage: 'Villa tidak ditemukan' })
  }

  const bookedRanges = await db
    .select({ checkIn: bookings.checkIn, checkOut: bookings.checkOut })
    .from(bookings)
    .where(and(
      eq(bookings.villaId, villa.id),
      or(
        eq(bookings.status, 'confirmed'),
        and(eq(bookings.status, 'pending_payment'), gt(bookings.paymentExpiresAt, new Date().toISOString())),
      )!,
      gte(bookings.checkOut, todayISO()),
    ))
    .orderBy(bookings.checkIn)
    .all()

  const [withImages] = await attachVillaImages(db, [villa])
  return { ...withImages, bookedRanges }
})
