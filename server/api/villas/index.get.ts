import { eq } from 'drizzle-orm'
import { villas } from '../../database/schema'
import { attachVillaImages } from '../../utils/images'
import type { PublicVilla } from '../../../shared/types/api'

export default defineEventHandler(async (event): Promise<PublicVilla[]> => {
  const db = useDB(event)
  const list = await db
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
    .where(eq(villas.active, true))
    .orderBy(villas.id)
    .all()

  return attachVillaImages(db, list)
})
