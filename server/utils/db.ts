import type { H3Event } from 'h3'
import { createError } from 'h3'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../database/schema'

export type AppDB = DrizzleD1Database<typeof schema>

export function getCloudflareEnv(event: H3Event): Record<string, unknown> | undefined {
  const cloudflare = event.context.cloudflare
  let env: unknown
  if (typeof cloudflare === 'object' && cloudflare !== null && 'env' in cloudflare) {
    env = cloudflare.env
  }
  if (!env) {
    env = (globalThis as unknown as Record<string, unknown>).__env__
  }
  return typeof env === 'object' && env !== null ? env as Record<string, unknown> : undefined
}

/**
 * Resolve the D1 binding. Nitro exposes Cloudflare bindings on
 * `event.context.cloudflare.env` (also in dev, via wrangler's platform proxy).
 */
export function useDB(event: H3Event): AppDB {
  const d1 = getCloudflareEnv(event)?.DB
  if (!d1) {
    throw createError({
      statusCode: 500,
      statusMessage: 'D1 binding "DB" tidak tersedia. Jalankan aplikasi lewat wrangler atau `nuxt dev` dengan wrangler.jsonc.',
    })
  }
  // The generated worker binding type and drizzle's D1 input type differ only
  // in their ambient declarations; the runtime object is the same D1 binding.
  return drizzle(d1 as unknown as Parameters<typeof drizzle>[0], { schema }) as AppDB
}
