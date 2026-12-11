import type { H3Event } from 'h3'
import { createError } from 'h3'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../database/schema'

export type AppDB = DrizzleD1Database<typeof schema>

/**
 * Resolve the D1 binding. Nitro exposes Cloudflare bindings on
 * `event.context.cloudflare.env` (also in dev, via wrangler's platform proxy).
 */
export function useDB(event: H3Event): AppDB {
  const env = (event.context.cloudflare as any)?.env ?? (globalThis as any).__env__
  const d1 = env?.DB
  if (!d1) {
    throw createError({
      statusCode: 500,
      statusMessage: 'D1 binding "DB" tidak tersedia. Jalankan aplikasi lewat wrangler atau `nuxt dev` dengan wrangler.jsonc.',
    })
  }
  return drizzle(d1 as any, { schema }) as AppDB
}
