import type { H3Event } from 'h3'
import { createError, deleteCookie, getCookie, getRequestURL, setCookie } from 'h3'

const COOKIE_NAME = 'villa_admin'
const SESSION_TTL_MS = 12 * 60 * 60 * 1000
const MIN_SESSION_SECRET_LENGTH = 32

export const DEV_ADMIN_EMAIL = 'admin@gmail.com'
export const DEV_ADMIN_PASSWORD = 'admin123456'
export const DEV_SESSION_SECRET = 'dev-only-session-secret-change-me'

export interface AdminConfig {
  email: string
  password: string
  sessionSecret: string
}

export interface RawAdminConfig {
  adminEmail?: unknown
  adminPassword?: unknown
  sessionSecret?: unknown
}

const encoder = new TextEncoder()

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')
}

/** Constant-time string comparison to avoid leaking secrets by timing. */
export function safeEqual(a: string, b: string): boolean {
  const left = encoder.encode(a)
  const right = encoder.encode(b)
  if (left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i++) diff |= left[i]! ^ right[i]!
  return diff === 0
}

async function hmacHex(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(value))
  return toHex(signature)
}

/**
 * Resolve admin credentials and the session signing secret. Development uses
 * documented defaults; production fails closed when anything is missing or
 * still set to a development default.
 */
export function resolveAdminConfig(raw: RawAdminConfig, dev: boolean): AdminConfig {
  let email = String(raw.adminEmail ?? '').trim()
  let password = String(raw.adminPassword ?? '')
  let sessionSecret = String(raw.sessionSecret ?? '')

  if (dev) {
    if (!email) email = DEV_ADMIN_EMAIL
    if (!password) password = DEV_ADMIN_PASSWORD
    if (!sessionSecret) sessionSecret = DEV_SESSION_SECRET
  }

  if (!email || !password || !sessionSecret) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Backoffice belum dikonfigurasi. Set NUXT_ADMIN_EMAIL, NUXT_ADMIN_PASSWORD, dan NUXT_SESSION_SECRET.',
    })
  }

  if (!dev) {
    if (password === DEV_ADMIN_PASSWORD) {
      throw createError({
        statusCode: 503,
        statusMessage: 'NUXT_ADMIN_PASSWORD masih memakai password development. Gunakan password kuat.',
      })
    }
    if (sessionSecret === DEV_SESSION_SECRET || sessionSecret.length < MIN_SESSION_SECRET_LENGTH) {
      throw createError({
        statusCode: 503,
        statusMessage: `NUXT_SESSION_SECRET minimal ${MIN_SESSION_SECRET_LENGTH} karakter dan tidak boleh memakai nilai development.`,
      })
    }
  }

  return { email, password, sessionSecret }
}

function getAdminConfig(event: H3Event): AdminConfig {
  const config = useRuntimeConfig(event)
  return resolveAdminConfig({
    adminEmail: config.adminEmail,
    adminPassword: config.adminPassword,
    sessionSecret: config.sessionSecret,
  }, Boolean(import.meta.dev))
}

export async function signAdminToken(secret: string, expiresAt: number): Promise<string> {
  const payload = String(expiresAt)
  return `${payload}.${await hmacHex(secret, payload)}`
}

export async function verifyAdminToken(
  secret: string,
  token: string | undefined,
  now = Date.now(),
): Promise<boolean> {
  const parts = token?.split('.') ?? []
  if (parts.length !== 2) return false
  const [payload, signature] = parts
  if (!payload || !signature) return false
  const expiresAt = Number(payload)
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return false
  const expected = await hmacHex(secret, payload)
  return safeEqual(signature, expected)
}

export function assertAdminPassword(event: H3Event, email: string, candidate: string): void {
  const { email: expectedEmail, password } = getAdminConfig(event)
  const emailOk = safeEqual(email.trim().toLowerCase(), expectedEmail.trim().toLowerCase())
  const passwordOk = safeEqual(candidate, password)
  if (!emailOk || !passwordOk) {
    throw createError({ statusCode: 401, statusMessage: 'Email atau password salah' })
  }
}

export async function createAdminSession(event: H3Event): Promise<void> {
  const { sessionSecret } = getAdminConfig(event)
  const token = await signAdminToken(sessionSecret, Date.now() + SESSION_TTL_MS)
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
  const { sessionSecret } = getAdminConfig(event)
  const valid = await verifyAdminToken(sessionSecret, getCookie(event, COOKIE_NAME))
  if (!valid) {
    throw createError({ statusCode: 401, statusMessage: 'Silakan login sebagai admin' })
  }
}
