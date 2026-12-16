import { and, asc, eq } from 'drizzle-orm'
import { createError, getRouterParam } from 'h3'
import { villaImages } from '../../../../../database/schema'
import { requireAdmin } from '../../../../../utils/auth'
import type { AppDB } from '../../../../../utils/db'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const villaId = Number(getRouterParam(event, 'id'))
  const imageId = Number(getRouterParam(event, 'imageId'))
  if (!Number.isInteger(villaId) || !Number.isInteger(imageId)) {
    throw createError({ statusCode: 400, statusMessage: 'ID tidak valid' })
  }

  const db = useDB(event)
  const gallery = await db
    .select()
    .from(villaImages)
    .where(eq(villaImages.villaId, villaId))
    .orderBy(asc(villaImages.sortOrder), asc(villaImages.id))
    .all()
  const exists = gallery.some(item => item.id === imageId)
  if (!exists) {
    throw createError({ statusCode: 404, statusMessage: 'Foto tidak ditemukan' })
  }

  const remaining = gallery.filter(item => item.id !== imageId)
  const renumber = remaining
    .map((item, position) => item.sortOrder === position
      ? null
      : db.update(villaImages).set({ sortOrder: position }).where(eq(villaImages.id, item.id)))
    .filter(statement => statement !== null)

  // Delete and renumber in one transactional D1 batch so sort_order stays
  // contiguous even if a statement fails midway.
  const statements = [
    db.delete(villaImages).where(and(eq(villaImages.villaId, villaId), eq(villaImages.id, imageId))),
    ...renumber,
  ]
  await db.batch(statements as unknown as Parameters<AppDB['batch']>[0])

  return { ok: true }
})
