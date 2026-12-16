import { sql } from 'drizzle-orm'
import { createError, getHeader, getRequestIP, setResponseHeader } from 'h3'
import type { H3Event } from 'h3'
import type { AppDB } from './db'
import { getCloudflareEnv } from './db'

interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

function isRateLimitBinding(value: unknown): value is RateLimitBinding {
  return typeof value === 'object'
    && value !== null
    && 'limit' in value
    && typeof value.limit === 'function'
}

function clientIp(event: H3Event): string {
  return getHeader(event, 'cf-connecting-ip')?.trim()
    || getRequestIP(event, { xForwardedFor: true })
    || 'unknown'
}

const CLEANUP_INTERVAL_MS = 60_000
let lastCleanupAt = 0

/**
 * Fixed-window counter stored in D1. Single UPSERT statement so concurrent
 * requests increment atomically.
 */
export async function consumeRateLimit(
  db: AppDB,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<{ allowed: boolean, retryAfterSeconds: number }> {
  const now = new Date()
  const nowIso = now.toISOString()
  const resetAt = new Date(now.getTime() + windowSeconds * 1000).toISOString()

  const row = await db.get<{ count: number, reset_at: string }>(sql`
    INSERT INTO rate_limits (key, count, reset_at)
    VALUES (${key}, 1, ${resetAt})
    ON CONFLICT(key) DO UPDATE SET
      count = CASE WHEN rate_limits.reset_at <= ${nowIso} THEN 1 ELSE rate_limits.count + 1 END,
      reset_at = CASE WHEN rate_limits.reset_at <= ${nowIso} THEN ${resetAt} ELSE rate_limits.reset_at END
    RETURNING count, reset_at
  `)

  if (!row) return { allowed: true, retryAfterSeconds: 0 }

  // Cleanup expired keys at most once per minute per isolate so normal
  // requests do not pay for an extra DELETE.
  if (row.count === 1 && now.getTime() - lastCleanupAt >= CLEANUP_INTERVAL_MS) {
    lastCleanupAt = now.getTime()
    await db.run(sql`DELETE FROM rate_limits WHERE reset_at <= ${nowIso}`)
  }

  if (row.count <= limit) return { allowed: true, retryAfterSeconds: 0 }

  const retryAfterSeconds = Math.max(1, Math.ceil((Date.parse(row.reset_at) - now.getTime()) / 1000))
  return { allowed: false, retryAfterSeconds }
}

export async function enforceRateLimit(
  event: H3Event,
  db: AppDB,
  bucket: string,
  limit: number,
  windowSeconds: number,
): Promise<void> {
  const ip = clientIp(event)
  const { allowed, retryAfterSeconds } = await consumeRateLimit(
    db,
    `${bucket}:${ip.slice(0, 100)}`,
    limit,
    windowSeconds,
  )
  if (!allowed) {
    setResponseHeader(event, 'retry-after', retryAfterSeconds)
    throw createError({ statusCode: 429, statusMessage: 'Terlalu banyak permintaan. Coba lagi nanti.' })
  }
}

/**
 * Prefer Cloudflare's edge rate-limit binding on hot public endpoints so they
 * don't write to D1 on every request. Falls back to the D1 counter when the
 * binding is unavailable (e.g. tests or non-Workers runtimes).
 */
export async function enforcePublicRateLimit(
  event: H3Event,
  db: AppDB,
  bucket: string,
  fallbackLimit: number,
  fallbackWindowSeconds: number,
): Promise<void> {
  const ip = clientIp(event)
  const binding = getCloudflareEnv(event)?.PUBLIC_RATE_LIMIT
  if (isRateLimitBinding(binding)) {
    const { success } = await binding.limit({ key: `${bucket}:${ip.slice(0, 100)}` })
    if (!success) {
      setResponseHeader(event, 'retry-after', fallbackWindowSeconds)
      throw createError({ statusCode: 429, statusMessage: 'Terlalu banyak permintaan. Coba lagi nanti.' })
    }
    return
  }
  await enforceRateLimit(event, db, bucket, fallbackLimit, fallbackWindowSeconds)
}
