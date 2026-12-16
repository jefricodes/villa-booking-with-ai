import { and, eq, gt, or } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { bookings, villas } from '../../database/schema'
import { todayISO } from '../../../shared/utils/dates'
import { attachVillaImages } from '../../utils/images'
import { enforcePublicRateLimit } from '../../utils/rate-limit'
import type { PublicVillaDetail } from '../../../shared/types/api'

export default defineEventHandler(async (event): Promise<PublicVillaDetail> => {
  const idOrSlug = getRouterParam(event, 'id') ?? ''
  const db = useDB(event)
  await enforcePublicRateLimit(event, db, 'villa-detail', 120, 60_000)

  const villa = await db
    .select({
      id: villas.id,
      slug: villas.slug,
      name: villas.name,
      tagline: villas.tagline,
      description: villas.description,
      pricePerNight: villas.pricePerNight,
      capacity: villas.capacity,
      bedrooms: villas.bedrooms,
    })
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
      gt(bookings.checkOut, todayISO()),
    ))
    .orderBy(bookings.checkIn)
    .all()

  const [withImages] = await attachVillaImages(db, [villa])
  if (!withImages) {
    throw createError({ statusCode: 404, statusMessage: 'Villa tidak ditemukan' })
  }
  return { ...withImages, bookedRanges }
})
