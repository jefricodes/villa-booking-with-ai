import type { H3Event } from 'h3'
import { createError, getHeader, getRequestIP, setResponseHeader } from 'h3'
import { sql } from 'drizzle-orm'
import type { AppDB } from './db'
import { getCloudflareEnv } from './db'

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000
const RATE_LIMIT_RETENTION_MS = 24 * 60 * 60 * 1000
let lastCleanupAt = 0

interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

function isRateLimitBinding(value: unknown): value is RateLimitBinding {
  return typeof value === 'object'
    && value !== null
    && 'limit' in value
    && typeof value.limit === 'function'
}

/**
 * Best-effort client identity for throttling. Cloudflare puts the real client
 * IP in `cf-connecting-ip`; fall back to h3's IP detection.
 */
export function clientFingerprint(event: H3Event): string {
  return getHeader(event, 'cf-connecting-ip')?.trim()
    || getRequestIP(event, { xForwardedFor: true })
    || 'unknown'
}

/**
 * Fixed-window counter stored in D1 so it is shared between Worker isolates.
 * The upsert + RETURNING is a single atomic statement.
 */
export async function consumeRateLimit(
  db: AppDB,
  bucket: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<RateLimitResult> {
  const windowStart = Math.floor(now / windowMs) * windowMs
  const row = await db.get<{ count: number, window_start: number }>(sql`
    INSERT INTO rate_limits (bucket, window_start, count)
    VALUES (${bucket}, ${windowStart}, 1)
    ON CONFLICT(bucket) DO UPDATE SET
      count = CASE
        WHEN rate_limits.window_start < ${windowStart} THEN 1
        ELSE rate_limits.count + 1
      END,
      window_start = CASE
        WHEN rate_limits.window_start < ${windowStart} THEN ${windowStart}
        ELSE rate_limits.window_start
      END
    RETURNING count, window_start
  `)
  const count = Number(row?.count ?? 1)
  const rowWindowStart = Number(row?.window_start ?? windowStart)

  // Bound table growth without adding a write to every request.
  if (now - lastCleanupAt >= CLEANUP_INTERVAL_MS) {
    lastCleanupAt = now
    try {
      await db.run(sql`DELETE FROM rate_limits WHERE window_start < ${now - RATE_LIMIT_RETENTION_MS}`)
    }
    catch (error) {
      console.error('Rate limit cleanup failed', error)
    }
  }

  return {
    allowed: count <= limit,
    remaining: Math.max(0, limit - count),
    retryAfterSeconds: Math.max(1, Math.ceil((rowWindowStart + windowMs - now) / 1000)),
  }
}

/**
 * Throw a 429 when the caller exceeds the window. Fails closed (503) if the
 * limiter store is unavailable so a missing migration or D1 error cannot
 * silently disable login/booking protection.
 */
export async function enforceRateLimit(
  event: H3Event,
  db: AppDB,
  bucket: string,
  limit: number,
  windowMs: number,
): Promise<void> {
  try {
    const result = await consumeRateLimit(
      db,
      `${bucket}:${clientFingerprint(event)}`,
      limit,
      windowMs,
    )
    if (!result.allowed) {
      setResponseHeader(event, 'retry-after', result.retryAfterSeconds)
      throw createError({
        statusCode: 429,
        statusMessage: 'Terlalu banyak permintaan. Coba lagi sebentar lagi.',
        data: { retryAfter: result.retryAfterSeconds },
      })
    }
  }
  catch (error: any) {
    if (error?.statusCode === 429) throw error
    console.error('Rate limiter unavailable', error)
    throw createError({
      statusCode: 503,
      statusMessage: 'Layanan pembatasan permintaan sedang tidak tersedia. Coba lagi sebentar lagi.',
    })
  }
}

/**
 * Public read endpoints use Cloudflare's edge rate-limit binding when present
 * so hot paths do not write to D1 on every request. Falls back to the shared
 * D1 counter when the binding is unavailable (tests / non-Workers runtimes).
 */
export async function enforcePublicRateLimit(
  event: H3Event,
  db: AppDB,
  bucket: string,
  limit: number,
  windowMs: number,
): Promise<void> {
  const binding = getCloudflareEnv(event)?.PUBLIC_RATE_LIMIT
  if (isRateLimitBinding(binding)) {
    const key = `${bucket}:${clientFingerprint(event).slice(0, 100)}`
    const { success } = await binding.limit({ key })
    if (!success) {
      setResponseHeader(event, 'retry-after', Math.ceil(windowMs / 1000))
      throw createError({
        statusCode: 429,
        statusMessage: 'Terlalu banyak permintaan. Coba lagi sebentar lagi.',
      })
    }
    return
  }
  await enforceRateLimit(event, db, bucket, limit, windowMs)
}
