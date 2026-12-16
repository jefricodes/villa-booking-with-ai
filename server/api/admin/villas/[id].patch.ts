import { eq } from 'drizzle-orm'
import { createError, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { villas } from '../../../database/schema'
import { requireAdmin } from '../../../utils/auth'
import { parseInput } from '../../../utils/validation'

const updateInput = z.object({
  // FIX: min 1 prevents an emptied input ("") from coercing to 0 and silently
  // making a villa free.
  pricePerNight: z.coerce.number().int().min(1).optional(),
  capacity: z.coerce.number().int().min(1).max(20).optional(),
  active: z.boolean().optional(),
})

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'ID villa tidak valid' })
  }

  const data = parseInput(updateInput, await readBody(event))
  if (!Object.keys(data).length) {
    throw createError({ statusCode: 400, statusMessage: 'Tidak ada perubahan yang dikirim' })
  }
  const db = useDB(event)

  const villa = await db.select().from(villas).where(eq(villas.id, id)).get()
  if (!villa) {
    throw createError({ statusCode: 404, statusMessage: 'Villa tidak ditemukan' })
  }

  return db
    .update(villas)
    .set(data)
    .where(eq(villas.id, id))
    .returning()
    .get()
})
