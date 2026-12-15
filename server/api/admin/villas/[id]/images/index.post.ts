import { desc, eq } from 'drizzle-orm'
import { createError, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { villaImages, villas } from '../../../../../database/schema'
import { requireAdmin } from '../../../../../utils/auth'
import { parseInput } from '../../../../../utils/validation'

const imageInput = z.object({
  url: z.string().trim().min(1).max(1000).refine(
    // FIX: reject protocol-relative "//host" URLs; only local "/path" or http(s)://.
    value => (value.startsWith('/') && !value.startsWith('//')) || /^https?:\/\//i.test(value),
    'URL harus diawali / (lokal) atau http(s)://',
  ),
  alt: z.string().trim().max(200).optional(),
})

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const villaId = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(villaId) || villaId <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'ID villa tidak valid' })
  }

  const data = parseInput(imageInput, await readBody(event))
  const db = useDB(event)

  const villa = await db.select({ id: villas.id }).from(villas).where(eq(villas.id, villaId)).get()
  if (!villa) {
    throw createError({ statusCode: 404, statusMessage: 'Villa tidak ditemukan' })
  }

  const last = await db
    .select({ sortOrder: villaImages.sortOrder })
    .from(villaImages)
    .where(eq(villaImages.villaId, villaId))
    .orderBy(desc(villaImages.sortOrder))
    .limit(1)
    .get()

  return db
    .insert(villaImages)
    .values({
      villaId,
      url: data.url,
      alt: data.alt ?? '',
      sortOrder: (last?.sortOrder ?? -1) + 1,
    })
    .returning()
    .get()
})
