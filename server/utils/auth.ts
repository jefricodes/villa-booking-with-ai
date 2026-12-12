import type { H3Event } from 'h3'
import { createError, getCookie, getHeader, getMethod, getRequestURL, setHeader } from 'h3'
import { adminConfigProblems } from './admin-config'
import { requireRole } from './authorize'
import { AUTH_COOKIE, clearAuthCookie, setAuthCookie } from './cookie'
import { safeEqual } from './crypto'
import { verifyPassword } from './password'
import { isSameOrigin } from './security'
import { signAccessToken, verifyAccessToken } from './token'

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export interface AdminConfig {
  email: string
  passwordHash: string
  sessionSecret: string
}

/**
 * Resolve admin credentials from environment variables only.
 *
 * There are no fallback credentials: if anything is missing, too short, or a
 * previously leaked value, the backoffice fails closed with 503 instead of
 * silently accepting a known password.
 */
export function getAdminConfig(event: H3Event): AdminConfig {
  const config = useRuntimeConfig(event)
  const email = String(config.adminEmail ?? '').trim()
  const passwordHash = String(config.adminPasswordHash ?? '').trim()
  const sessionSecret = String(config.sessionSecret ?? '')

  const problems = adminConfigProblems({ email, passwordHash, sessionSecret })
  if (problems.length) {
    throw createError({
      statusCode: 503,
      statusMessage: `Backoffice dinonaktifkan: ${problems.join('; ')}.`,
    })
  }

  return { email, passwordHash, sessionSecret }
}

/**
 * Reject cross-site mutations. Browsers always send Origin on cross-origin
 * POST/PATCH/DELETE, so a mismatching header is a CSRF attempt.
 */
export function assertSameOrigin(event: H3Event): void {
  if (!MUTATING_METHODS.has(getMethod(event).toUpperCase())) return

  if (!isSameOrigin(
    getRequestURL(event).toString(),
    getHeader(event, 'origin'),
    getHeader(event, 'referer'),
  )) {
    throw createError({ statusCode: 403, statusMessage: 'Permintaan lintas situs ditolak' })
  }
}

/** Compare secrets through fixed-length digests so length is not leaked. */
export async function assertAdminPassword(event: H3Event, email: string, candidate: string): Promise<void> {
  const { email: expectedEmail, passwordHash } = getAdminConfig(event)
  const emailOk = safeEqual(email.trim().toLowerCase(), expectedEmail.trim().toLowerCase())
  // PBKDF2 verification; a malformed stored hash simply fails.
  const passwordOk = await verifyPassword(candidate, passwordHash)

  // Evaluate both comparisons before deciding, without short-circuiting.
  if (!(emailOk && passwordOk)) {
    throw createError({ statusCode: 401, statusMessage: 'Email atau password salah' })
  }
}

export async function createAdminSession(event: H3Event): Promise<void> {
  // Single-admin backoffice: the env credential authenticates the one admin
  // role. The JWT is signed with NUXT_SESSION_SECRET, never the password.
  const token = await signAccessToken({ userId: 'admin', role: 'admin' })
  setAuthCookie(event, token)
}

export function clearAdminSession(event: H3Event): void {
  clearAuthCookie(event)
}

/** Check the session cookie without throwing (used by page redirects). */
export async function hasValidAdminSession(event: H3Event): Promise<boolean> {
  const token = getCookie(event, AUTH_COOKIE)
  if (!token) return false
  return (await verifyAccessToken(token)) !== null
}

/** Drop a cookie that no longer verifies so browsers stop sending it. */
export function clearInvalidAdminSession(event: H3Event): void {
  if (getCookie(event, AUTH_COOKIE)) clearAdminSession(event)
}

export async function requireAdmin(event: H3Event): Promise<void> {
  assertSameOrigin(event)

  try {
    await requireRole(event, ['admin'])
  }
  catch (error) {
    const forbidden = (error as { statusCode?: number }).statusCode === 403
    // A rotated NUXT_SESSION_SECRET (or logout elsewhere) leaves browsers with a
    // dead cookie; remove it instead of making them carry it for days.
    clearInvalidAdminSession(event)
    setHeader(event, 'WWW-Authenticate', 'Cookie realm="admin"')

    if (forbidden) {
      throw createError({ statusCode: 403, statusMessage: 'Akses ditolak: butuh role admin' })
    }
    throw createError({
      statusCode: 401,
      statusMessage: getCookie(event, AUTH_COOKIE)
        ? 'Sesi admin tidak valid atau sudah kedaluwarsa'
        : 'Silakan login sebagai admin',
    })
  }
}
