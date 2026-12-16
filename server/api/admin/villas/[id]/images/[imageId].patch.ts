import { and, asc, eq } from 'drizzle-orm'
import { createError, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { villaImages } from '../../../../../database/schema'
import { requireAdmin } from '../../../../../utils/auth'
import { parseInput } from '../../../../../utils/validation'
import type { AppDB } from '../../../../../utils/db'

const imageUpdate = z.object({
  alt: z.string().trim().max(200).optional(),
  move: z.enum(['up', 'down']).optional(),
})

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const villaId = Number(getRouterParam(event, 'id'))
  const imageId = Number(getRouterParam(event, 'imageId'))
  if (!Number.isInteger(villaId) || !Number.isInteger(imageId)) {
    throw createError({ statusCode: 400, statusMessage: 'ID tidak valid' })
  }

  const data = parseInput(imageUpdate, await readBody(event))
  const db = useDB(event)

  const image = await db
    .select()
    .from(villaImages)
    .where(and(eq(villaImages.id, imageId), eq(villaImages.villaId, villaId)))
    .get()
  if (!image) {
    throw createError({ statusCode: 404, statusMessage: 'Foto tidak ditemukan' })
  }

  if (data.alt !== undefined) {
    await db.update(villaImages).set({ alt: data.alt }).where(eq(villaImages.id, imageId))
  }

  if (data.move) {
    const gallery = await db
      .select()
      .from(villaImages)
      .where(eq(villaImages.villaId, villaId))
      .orderBy(asc(villaImages.sortOrder), asc(villaImages.id))
      .all()

    const index = gallery.findIndex(item => item.id === imageId)
    const target = data.move === 'up' ? index - 1 : index + 1
    const current = gallery[index]
    const neighbour = gallery[target]
    if (current && neighbour) {
      const reordered = [...gallery]
      reordered[index] = neighbour
      reordered[target] = current
      const updates = reordered.map((item, position) =>
        db.update(villaImages).set({ sortOrder: position }).where(eq(villaImages.id, item.id)),
      )
      // Drizzle's batch type requires a non-empty tuple; updates.length >= 2 here.
      await db.batch(updates as unknown as Parameters<AppDB['batch']>[0])
    }
  }

  return db.select().from(villaImages).where(eq(villaImages.id, imageId)).get()
})
