import { and, asc, eq } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { villaImages } from '../../../../../database/schema'
import { requireAdmin } from '../../../../../utils/auth'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const villaId = Number(getRouterParam(event, 'id'))
  const imageId = Number(getRouterParam(event, 'imageId'))
  if (!Number.isInteger(villaId) || !Number.isInteger(imageId)) {
    throw createError({ statusCode: 400, statusMessage: 'ID tidak valid' })
  }

  const db = useDB(event)
  const image = await db
    .select({ id: villaImages.id })
    .from(villaImages)
    .where(and(eq(villaImages.id, imageId), eq(villaImages.villaId, villaId)))
    .get()
  if (!image) {
    throw createError({ statusCode: 404, statusMessage: 'Foto tidak ditemukan' })
  }

  await db.delete(villaImages).where(eq(villaImages.id, imageId))

  const remaining = await db
    .select()
    .from(villaImages)
    .where(eq(villaImages.villaId, villaId))
    .orderBy(asc(villaImages.sortOrder), asc(villaImages.id))
    .all()
  for (const [position, item] of remaining.entries()) {
    if (item.sortOrder !== position) {
      await db.update(villaImages).set({ sortOrder: position }).where(eq(villaImages.id, item.id))
    }
  }

  return { ok: true }
})
