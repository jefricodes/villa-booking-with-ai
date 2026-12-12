import type { H3Event } from 'h3'
import { sha256Hex } from './crypto'

/**
 * Fixed-window rate limiter backed by Nitro's `useStorage('cache')`.
 *
 * The client IP is hashed before it becomes part of the storage key, so the
 * cache never holds a raw address. On Cloudflare this storage is per-isolate
 * unless a KV namespace is bound; it complements (does not replace) the
 * durable D1 login throttle in `login-throttle.ts`.
 */

export interface RateLimitRecord {
  count: number
  expiresAt: number
}

async function storageKey(event: H3Event, keyPrefix: string): Promise<string> {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  return `ratelimit:${keyPrefix}:${await sha256Hex(ip)}`
}

export async function checkRateLimit(
  event: H3Event,
  keyPrefix: string,
  limit = 5,
  windowSeconds = 60,
) {
  const storage = useStorage('cache')
  const key = await storageKey(event, keyPrefix)
  const record = await storage.getItem<RateLimitRecord>(key)
  const now = Date.now()

  if (!record || now > record.expiresAt) {
    await storage.setItem(key, { count: 1, expiresAt: now + windowSeconds * 1000 })
    return { remaining: limit - 1 }
  }

  if (record.count >= limit) {
    throw createError({ statusCode: 429, statusMessage: 'Terlalu banyak percobaan. Coba lagi nanti.' })
  }

  const next = { count: record.count + 1, expiresAt: record.expiresAt }
  await storage.setItem(key, next)
  return { remaining: Math.max(limit - next.count, 0) }
}

/** Clear the counter for this IP, e.g. after a successful login. */
export async function resetRateLimit(event: H3Event, keyPrefix: string) {
  await useStorage('cache').removeItem(await storageKey(event, keyPrefix))
}
