import type { H3Event } from 'h3'
import { createError, deleteCookie, getCookie, getRequestURL, setCookie } from 'h3'

const COOKIE_NAME = 'villa_admin'
const SESSION_TTL_MS = 12 * 60 * 60 * 1000

// Backoffice credentials. These are the single admin account used by the
// production site. Keep them here (or override with NUXT_ADMIN_EMAIL /
// NUXT_ADMIN_PASSWORD secrets) rather than relying on a session secret.
const ADMIN_EMAIL = 'admin@gmail.com'
const ADMIN_PASSWORD = 'admin123456'

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')
}

/** Constant-time string comparison to avoid leaking secrets by timing. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function sign(value: string): Promise<string> {
  // Derive a deterministic signature from the admin credentials themselves,
  // so no separate session secret is required.
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(`${ADMIN_EMAIL}:${ADMIN_PASSWORD}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))
  return toHex(signature)
}

export function getAdminCredentials(event: H3Event): { email: string, password: string } {
  // Read from runtimeConfig, which is populated from .env / Cloudflare vars
  // (NUXT_ADMIN_EMAIL and NUXT_ADMIN_PASSWORD). Fall back to the built-in
  // account only when those values are not provided.
  const config = useRuntimeConfig(event)
  const email = String(config.adminEmail ?? '').trim() || ADMIN_EMAIL
  const password = String(config.adminPassword ?? '') || ADMIN_PASSWORD

  if (!email || !password) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Backoffice belum dikonfigurasi. Set NUXT_ADMIN_EMAIL dan NUXT_ADMIN_PASSWORD.',
    })
  }

  return { email, password }
}

export function assertAdminPassword(event: H3Event, email: string, candidate: string): void {
  const { email: expectedEmail, password } = getAdminCredentials(event)
  if (!safeEqual(email.trim().toLowerCase(), expectedEmail.trim().toLowerCase()) || !safeEqual(candidate, password)) {
    throw createError({ statusCode: 401, statusMessage: 'Email atau password salah' })
  }
}

export async function createAdminSession(event: H3Event): Promise<void> {
  const payload = String(Date.now() + SESSION_TTL_MS)
  const token = `${payload}.${await sign(payload)}`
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
  getAdminCredentials(event)

  const token = getCookie(event, COOKIE_NAME)
  const [payload, signature] = token?.split('.') ?? []
  if (!payload || !signature || !Number.isFinite(Number(payload)) || Number(payload) < Date.now()) {
    throw createError({ statusCode: 401, statusMessage: 'Silakan login sebagai admin' })
  }

  const expected = await sign(payload)
  if (!safeEqual(signature, expected)) {
    throw createError({ statusCode: 401, statusMessage: 'Sesi admin tidak valid' })
  }
}
