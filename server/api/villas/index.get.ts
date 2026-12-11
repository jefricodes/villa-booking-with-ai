import { eq } from 'drizzle-orm'
import { villas } from '../../database/schema'
import { attachVillaImages } from '../../utils/images'

export default defineEventHandler(async (event) => {
  const db = useDB(event)
  const list = await db
    .select()
    .from(villas)
    .where(eq(villas.active, true))
    .orderBy(villas.id)
    .all()

  return attachVillaImages(db, list)
})
