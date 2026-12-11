import { asc, inArray } from 'drizzle-orm'
import type { AppDB } from './db'
import type { VillaImage } from '../database/schema'
import { villaImages } from '../database/schema'

/**
 * Attach each villa's gallery (sorted, first image = cover) to a list of villas.
 */
export async function attachVillaImages<T extends { id: number }>(
  db: AppDB,
  villas: T[],
): Promise<Array<T & { images: VillaImage[] }>> {
  if (!villas.length) return []

  const rows = await db
    .select()
    .from(villaImages)
    .where(inArray(villaImages.villaId, villas.map(villa => villa.id)))
    .orderBy(asc(villaImages.sortOrder), asc(villaImages.id))
    .all()

  const grouped = new Map<number, VillaImage[]>()
  for (const row of rows) {
    const list = grouped.get(row.villaId) ?? []
    list.push(row)
    grouped.set(row.villaId, list)
  }

  return villas.map(villa => ({ ...villa, images: grouped.get(villa.id) ?? [] }))
}
