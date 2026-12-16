import { eq, sql } from 'drizzle-orm'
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

  // Atomic append: compute the next sort order inside the same INSERT so two
  // concurrent admin requests cannot reuse the same position.
  const inserted = await db.get<{ id: number }>(sql`
    INSERT INTO villa_images (villa_id, url, alt, sort_order)
    SELECT ${villaId}, ${data.url}, ${data.alt ?? ''}, COALESCE(MAX(sort_order), -1) + 1
    FROM villa_images
    WHERE villa_id = ${villaId}
    RETURNING id
  `)
  if (!inserted) {
    throw createError({ statusCode: 500, statusMessage: 'Gagal menambahkan foto' })
  }

  return db.select().from(villaImages).where(eq(villaImages.id, inserted.id)).get()
})
