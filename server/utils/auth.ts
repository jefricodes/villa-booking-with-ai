import type { H3Event } from 'h3'
import { createError, deleteCookie, getCookie, getRequestURL, setCookie } from 'h3'
import { eq } from 'drizzle-orm'
import { authState } from '../database/schema'

const COOKIE_NAME = 'villa_admin'
const SESSION_TTL_MS = 12 * 60 * 60 * 1000
/**
 * Session token format version. Bump it whenever the payload or signing
 * scheme changes: every cookie minted by an older version is rejected.
 * Rotating NUXT_SESSION_SECRET also invalidates all existing cookies because
 * the HMAC signature is derived entirely from that secret.
 */
const TOKEN_VERSION = 'v2'
const MIN_SECRET_LENGTH = 32

/**
 * Password hashes are PBKDF2-HMAC-SHA256:
 * `pbkdf2-sha256$iterations$saltHex$hashHex`.
 *
 * Cloudflare Workers Web Crypto rejects PBKDF2 iteration counts above
 * 100.000 (`NotSupportedError`), so the verifier caps at that value and fails
 * closed for older/stronger hashes instead of throwing at login time.
 */
const PASSWORD_HASH_ALGORITHM = 'pbkdf2-sha256'
const PASSWORD_HASH_MIN_ITERATIONS = 10_000
const PASSWORD_HASH_MAX_ITERATIONS = 100_000
const PASSWORD_HASH_KEY_BITS = 256

/**
 * Admin auth needs three environment variables (Nuxt runtime config):
 * - NUXT_ADMIN_EMAIL         backoffice login email
 * - NUXT_ADMIN_PASSWORD_HASH PBKDF2 hash of the login password (never the password itself)
 * - NUXT_SESSION_SECRET      HMAC key for the session cookie (>= 32 characters, separate from the hash)
 *
 * Locally put them in `.dev.vars` (git-ignored). In production use
 * `wrangler secret put <NAME>`. There are deliberately no fallback values.
 */
export interface AdminSession {
  role: string
  iat: number
  exp: number
}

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

function fromHex(value: string): Uint8Array<ArrayBuffer> | null {
  if (!value || value.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(value)) return null
  const bytes = new Uint8Array(value.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

function toBase64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): string {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  return atob(padded)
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

export function getAdminConfig(event: H3Event): { email: string, passwordHash: string } {
  const config = useRuntimeConfig(event)
  const email = String(config.adminEmail ?? '').trim()
  const passwordHash = String(config.adminPasswordHash ?? '').trim()

  if (!email || !passwordHash) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Backoffice belum dikonfigurasi. Set NUXT_ADMIN_EMAIL dan NUXT_ADMIN_PASSWORD_HASH.',
    })
  }

  return { email, passwordHash }
}

export function getSessionSecret(event: H3Event): string {
  const config = useRuntimeConfig(event)
  const secret = String(config.sessionSecret ?? '')
  const passwordHash = String(config.adminPasswordHash ?? '').trim()
  // The cookie signing key must never be the same value as the stored
  // password hash: leaking one must not compromise the other.
  if (secret.length < MIN_SECRET_LENGTH || (passwordHash && secret === passwordHash)) {
    throw createError({
      statusCode: 503,
      statusMessage: `Sesi admin belum dikonfigurasi. Set NUXT_SESSION_SECRET (minimal ${MIN_SECRET_LENGTH} karakter, berbeda dari NUXT_ADMIN_PASSWORD_HASH).`,
    })
  }
  return secret
}

/** Constant-time PBKDF2 verification. Malformed hashes fail closed. */
export async function verifyAdminPassword(candidate: string, storedHash: string): Promise<boolean> {
  const [algorithm, iterationsRaw, saltHex, expectedHex] = storedHash.trim().split('$')
  if (algorithm !== PASSWORD_HASH_ALGORITHM) return false

  const iterations = Number(iterationsRaw)
  const salt = fromHex(saltHex ?? '')
  const expected = expectedHex ?? ''
  if (
    !Number.isInteger(iterations)
    || iterations < PASSWORD_HASH_MIN_ITERATIONS
    || iterations > PASSWORD_HASH_MAX_ITERATIONS
    || !salt
    || expected.length !== PASSWORD_HASH_KEY_BITS / 4
    || !fromHex(expected)
  ) {
    return false
  }

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(candidate),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    PASSWORD_HASH_KEY_BITS,
  )
  return safeEqual(toHex(derived), expected.toLowerCase())
}

export async function assertAdminPassword(event: H3Event, email: string, candidate: string): Promise<void> {
  const { email: expectedEmail, passwordHash } = getAdminConfig(event)
  // Evaluate both checks so a wrong email does not skip the expensive hash
  // verification and leak which half of the credential was wrong by timing.
  const emailMatches = safeEqual(email.trim().toLowerCase(), expectedEmail.toLowerCase())
  const passwordMatches = await verifyAdminPassword(candidate, passwordHash)
  if (!emailMatches || !passwordMatches) {
    throw createError({ statusCode: 401, statusMessage: 'Email atau password salah' })
  }
}

/** Build a signed session token. Exported so tests can mint admin/non-admin tokens. */
export async function createSessionToken(
  secret: string,
  payload: Pick<AdminSession, 'role'> & Partial<Pick<AdminSession, 'iat' | 'exp'>>,
): Promise<string> {
  const now = Date.now()
  const session: AdminSession = {
    role: payload.role,
    iat: payload.iat ?? now,
    exp: payload.exp ?? now + SESSION_TTL_MS,
  }
  const body = toBase64Url(JSON.stringify(session))
  const unsigned = `${TOKEN_VERSION}.${body}`
  return `${unsigned}.${await sign(secret, unsigned)}`
}

/** Verify signature and expiry only. Returns null for anything malformed. */
export async function verifySessionToken(secret: string, token: string | undefined): Promise<AdminSession | null> {
  if (!token) return null
  const [version, body, signature] = token.split('.')
  if (version !== TOKEN_VERSION || !body || !signature) return null

  const expected = await sign(secret, `${version}.${body}`)
  if (!safeEqual(signature, expected)) return null

  let session: AdminSession
  try {
    session = JSON.parse(fromBase64Url(body))
  }
  catch {
    return null
  }
  if (
    typeof session?.role !== 'string'
    || !Number.isFinite(session.iat)
    || !Number.isFinite(session.exp)
    || session.exp < Date.now()
  ) {
    return null
  }
  return session
}

/**
 * Timestamp (ms) before which every session is revoked. Stored in D1 so
 * "logout all" works across every Worker isolate, not just one process.
 */
export async function getSessionsValidAfter(event: H3Event): Promise<number> {
  const db = useDB(event)
  const row = await db
    .select({ sessionsValidAfter: authState.sessionsValidAfter })
    .from(authState)
    .where(eq(authState.id, 1))
    .get()
  const parsed = row ? Date.parse(row.sessionsValidAfter) : 0
  return Number.isFinite(parsed) ? parsed : 0
}

/** Invalidate every session issued so far (including the caller's own). */
export async function revokeAllSessions(event: H3Event): Promise<string> {
  const db = useDB(event)
  const now = new Date().toISOString()
  await db
    .insert(authState)
    .values({ id: 1, sessionsValidAfter: now })
    .onConflictDoUpdate({ target: authState.id, set: { sessionsValidAfter: now } })
  return now
}

export async function createAdminSession(event: H3Event): Promise<void> {
  const token = await createSessionToken(getSessionSecret(event), { role: 'admin' })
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

/** 401 when the session is missing, invalid, expired, or revoked. */
export async function readAdminSession(event: H3Event): Promise<AdminSession> {
  const session = await verifySessionToken(getSessionSecret(event), getCookie(event, COOKIE_NAME))
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Silakan login sebagai admin' })
  }
  if (session.iat <= await getSessionsValidAfter(event)) {
    throw createError({ statusCode: 401, statusMessage: 'Sesi admin sudah tidak berlaku. Silakan login ulang.' })
  }
  return session
}

/** 401 for a bad session, 403 when the session is valid but not an admin. */
export async function requireAdmin(event: H3Event): Promise<AdminSession> {
  const session = await readAdminSession(event)
  if (session.role !== 'admin') {
    throw createError({ statusCode: 403, statusMessage: 'Akses ditolak: butuh role admin' })
  }
  return session
}
