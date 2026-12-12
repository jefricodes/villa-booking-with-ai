import { and, eq, gte, lt } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { createError, getHeader, getRequestIP } from 'h3'
import { loginAttempts } from '../database/schema'
import type { AppDB } from './db'
import { toHex } from './crypto'

export const LOGIN_WINDOW_MS = 15 * 60 * 1000
export const MAX_LOGIN_FAILURES = 5

const encoder = new TextEncoder()

function clientIp(event: H3Event): string {
  return getHeader(event, 'cf-connecting-ip')
    || getHeader(event, 'x-real-ip')
    || getRequestIP(event, { xForwardedFor: true })
    || 'unknown'
}

/**
 * Salted hash of the client IP. The raw IP is never stored, so the throttle
 * table contains no directly identifiable data.
 */
export async function loginThrottleKey(event: H3Event, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`${clientIp(event)}:${salt}`))
  return toHex(digest)
}

export async function assertLoginAllowed(db: AppDB, key: string): Promise<void> {
  const cutoff = Date.now() - LOGIN_WINDOW_MS

  // Lazy cleanup: D1 has no scheduler, so old rows are removed on use.
  await db.delete(loginAttempts).where(lt(loginAttempts.attemptedAt, cutoff))

  const rows = await db
    .select({ attemptedAt: loginAttempts.attemptedAt })
    .from(loginAttempts)
    .where(and(eq(loginAttempts.ipHash, key), gte(loginAttempts.attemptedAt, cutoff)))
    .all()

  if (rows.length >= MAX_LOGIN_FAILURES) {
    throw createError({
      statusCode: 429,
      statusMessage: `Terlalu banyak percobaan login. Coba lagi dalam ${LOGIN_WINDOW_MS / 60_000} menit.`,
    })
  }
}

export async function recordLoginFailure(db: AppDB, key: string): Promise<void> {
  await db.insert(loginAttempts).values({ ipHash: key, attemptedAt: Date.now() })
}

export async function clearLoginFailures(db: AppDB, key: string): Promise<void> {
  await db.delete(loginAttempts).where(eq(loginAttempts.ipHash, key))
}
