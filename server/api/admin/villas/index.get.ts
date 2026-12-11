import { requireAdmin } from '../../../utils/auth'
import { villas } from '../../../database/schema'
import { attachVillaImages } from '../../../utils/images'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const db = useDB(event)
  const list = await db.select().from(villas).orderBy(villas.id).all()
  return attachVillaImages(db, list)
})
