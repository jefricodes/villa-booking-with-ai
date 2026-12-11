import type { H3Event } from 'h3'
import { createError, deleteCookie, getCookie, getRequestURL, setCookie } from 'h3'

const COOKIE_NAME = 'villa_admin'
const SESSION_TTL_MS = 12 * 60 * 60 * 1000

// Values shipped in nuxt.config.ts for local development only. In a
// production build the admin area refuses to work while these are active, so
// a forgotten secret can never become a production backdoor.
const DEV_PASSWORD = 'admin123'
const DEV_SECRET = 'dev-only-secret-change-me'

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')
}

/** Constant-time string comparison to avoid leaking the signature by timing. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function sign(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))
  return toHex(signature)
}

/**
 * Read and validate the admin credentials. Throws 503 when the deployment is
 * not configured instead of silently falling back to the public demo password.
 */
export function getAdminCredentials(event: H3Event): { password: string, secret: string } {
  const config = useRuntimeConfig(event)
  const password = String(config.adminPassword ?? '')
  const secret = String(config.sessionSecret ?? '')

  const missing = !password || !secret
  const usingDevDefaults = password === DEV_PASSWORD || secret === DEV_SECRET
  if (missing || (!import.meta.dev && usingDevDefaults)) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Backoffice belum dikonfigurasi. Set secret NUXT_ADMIN_PASSWORD dan NUXT_SESSION_SECRET yang kuat.',
    })
  }

  return { password, secret }
}

export function assertAdminPassword(event: H3Event, candidate: string): void {
  const { password } = getAdminCredentials(event)
  if (!safeEqual(candidate, password)) {
    throw createError({ statusCode: 401, statusMessage: 'Password salah' })
  }
}

export async function createAdminSession(event: H3Event): Promise<void> {
  const { secret } = getAdminCredentials(event)
  const payload = String(Date.now() + SESSION_TTL_MS)
  const token = `${payload}.${await sign(secret, payload)}`
  setCookie(event, COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
    secure: getRequestURL(event).protocol === 'https:',
  })
}

export function clearAdminSession(event: H3Event): void {
  deleteCookie(event, COOKIE_NAME, { path: '/' })
}

export async function requireAdmin(event: H3Event): Promise<void> {
  const { secret } = getAdminCredentials(event)

  const token = getCookie(event, COOKIE_NAME)
  const [payload, signature] = token?.split('.') ?? []
  if (!payload || !signature || !Number.isFinite(Number(payload)) || Number(payload) < Date.now()) {
    throw createError({ statusCode: 401, statusMessage: 'Silakan login sebagai admin' })
  }

  const expected = await sign(secret, payload)
  if (!safeEqual(signature, expected)) {
    throw createError({ statusCode: 401, statusMessage: 'Sesi admin tidak valid' })
  }
}
