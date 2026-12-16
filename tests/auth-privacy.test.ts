import { createHmac, pbkdf2Sync } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { createApp, createRouter, defineEventHandler, toNodeListener } from 'h3'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '../server/database/schema'
import { authState, bookings } from '../server/database/schema'
import type { AppDB } from '../server/utils/db'

/**
 * End-to-end-ish auth/privacy tests: real handlers mounted in a tiny h3 app,
 * backed by an isolated local D1 database (same approach as the overlap test).
 */
const TEST_SECRET = 'test-session-secret-with-more-than-32-chars'
const OTHER_SECRET = 'a-completely-different-secret-also-32-chars'
const TEST_PASSWORD = 'test-password'
// Tests use the minimum accepted work factor to stay fast; production hashes
// use 100.000 iterations (the Cloudflare Workers Web Crypto maximum).
const TEST_ITERATIONS = 10_000
const TEST_SALT_HEX = '00112233445566778899aabbccddeeff'

function hashPassword(password: string, iterations = TEST_ITERATIONS): string {
  const salt = Buffer.from(TEST_SALT_HEX, 'hex')
  const hash = pbkdf2Sync(password, salt, iterations, 32, 'sha256')
  return `pbkdf2-sha256$${iterations}$${TEST_SALT_HEX}$${hash.toString('hex')}`
}

/** A cookie in the old v1 format: valid HMAC, but the version is no longer accepted. */
function createLegacyV1Token(secret: string, role = 'admin'): string {
  const now = Date.now()
  const body = Buffer.from(JSON.stringify({ role, iat: now, exp: now + 3_600_000 })).toString('base64url')
  const unsigned = `v1.${body}`
  const signature = createHmac('sha256', secret).update(unsigned).digest('hex')
  return `${unsigned}.${signature}`
}

let proxy: any
let db: AppDB
let persistDir: string
let server: Server
let baseUrl: string
let auth: typeof import('../server/utils/auth')
let runtimeConfig: Record<string, unknown>

function cookie(token: string): Record<string, string> {
  return { cookie: `villa_admin=${token}` }
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${baseUrl}${path}`, init)
}

async function seedBooking(overrides: Partial<typeof bookings.$inferInsert> = {}) {
  return db.insert(bookings).values({
    code: 'TEST-PUB1',
    villaId: 1,
    guestName: 'Tamu Uji',
    guestEmail: 'tamu@example.com',
    guestPhone: '08123456789',
    checkIn: '2027-02-10',
    checkOut: '2027-02-12',
    guests: 2,
    nights: 2,
    totalPrice: 3_400_000,
    status: 'pending_payment',
    notes: 'catatan internal tamu',
    paymentExpiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    ...overrides,
  }).returning().get()
}

beforeAll(async () => {
  persistDir = mkdtempSync(join(tmpdir(), 'villa-auth-d1-'))
  const { getPlatformProxy } = await import('wrangler') as any
  proxy = await getPlatformProxy({
    configPath: resolve(process.cwd(), 'wrangler.jsonc'),
    persist: { path: persistDir },
  })

  const d1 = proxy.env.DB
  const migrationsDir = resolve(process.cwd(), 'server/database/migrations')
  const prefix = (name: string) => Number(name.match(/^\d+/)?.[0] ?? 0)
  const files = readdirSync(migrationsDir)
    .filter(name => name.endsWith('.sql'))
    .sort((a, b) => prefix(a) - prefix(b) || a.localeCompare(b))

  for (const file of files) {
    for (const statement of readFileSync(join(migrationsDir, file), 'utf8')
      .replace(/^\s*--.*$/gm, '')
      .split(/;\s*(?:\n|$)/)
      .map(part => part.trim())
      .filter(Boolean)) {
      await d1.prepare(statement).run()
    }
  }

  db = drizzle(d1, { schema }) as unknown as AppDB

  runtimeConfig = {
    adminEmail: 'admin@test.local',
    adminPasswordHash: hashPassword(TEST_PASSWORD),
    sessionSecret: TEST_SECRET,
    telegramBotToken: '',
    telegramChatId: '',
  }
  vi.stubGlobal('useRuntimeConfig', () => runtimeConfig)
  vi.stubGlobal('useDB', () => db)
  vi.stubGlobal('defineEventHandler', defineEventHandler)

  auth = await import('../server/utils/auth')
  const middleware = (await import('../server/middleware/admin-auth')).default
  const login = (await import('../server/api/admin/login.post')).default
  const meHandler = (await import('../server/api/admin/me.get')).default
  const adminBookings = (await import('../server/api/admin/bookings/index.get')).default
  const logoutAll = (await import('../server/api/admin/logout-all.post')).default
  const publicBooking = (await import('../server/api/bookings/[code].get')).default
  const payBooking = (await import('../server/api/bookings/[code]/pay.post')).default
  const cancelBooking = (await import('../server/api/bookings/[code]/cancel.post')).default
  const availability = (await import('../server/api/villas/[id]/availability.get')).default

  const router = createRouter()
  router.post('/api/admin/login', login)
  router.get('/api/admin/me', meHandler)
  router.get('/api/admin/bookings', adminBookings)
  router.post('/api/admin/logout-all', logoutAll)
  // Dummy endpoint that does NOT call requireAdmin: only the middleware protects it.
  router.get('/api/admin/protected', defineEventHandler(() => ({ ok: true })))
  router.get('/api/bookings/:code', publicBooking)
  router.post('/api/bookings/:code/pay', payBooking)
  router.post('/api/bookings/:code/cancel', cancelBooking)
  router.get('/api/villas/:id/availability', availability)

  const app = createApp()
  app.use(middleware)
  app.use(router)

  server = createServer(toNodeListener(app))
  await new Promise<void>(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise<void>((resolveClose) => { server?.close(() => resolveClose()) })
  await proxy?.dispose()
  vi.unstubAllGlobals()
  if (persistDir) rmSync(persistDir, { recursive: true, force: true })
})

beforeEach(async () => {
  await db.delete(bookings)
  await db.update(authState).set({ sessionsValidAfter: '1970-01-01T00:00:00.000Z' }).where(eq(authState.id, 1))
})

describe('admin auth middleware', () => {
  it('returns 401 without a session', async () => {
    expect((await request('/api/admin/protected')).status).toBe(401)
  })

  it('returns 401 for an expired session', async () => {
    const token = await auth.createSessionToken(TEST_SECRET, { role: 'admin', exp: Date.now() - 1000 })
    expect((await request('/api/admin/protected', { headers: cookie(token) })).status).toBe(401)
  })

  it('returns 401 for a tampered session', async () => {
    const token = await auth.createSessionToken(TEST_SECRET, { role: 'admin' })
    const tampered = `${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`
    expect((await request('/api/admin/protected', { headers: cookie(tampered) })).status).toBe(401)
  })

  it('returns 401 for a legacy v1 cookie even with a valid HMAC', async () => {
    const legacy = createLegacyV1Token(TEST_SECRET)
    expect((await request('/api/admin/protected', { headers: cookie(legacy) })).status).toBe(401)
  })

  it('returns 401 for a cookie signed with a different secret', async () => {
    const token = await auth.createSessionToken(OTHER_SECRET, { role: 'admin' })
    expect((await request('/api/admin/protected', { headers: cookie(token) })).status).toBe(401)
  })

  it('returns 403 for a valid session without the admin role', async () => {
    const token = await auth.createSessionToken(TEST_SECRET, { role: 'guest' })
    expect((await request('/api/admin/protected', { headers: cookie(token) })).status).toBe(403)
  })

  it('returns 200 for a valid admin session', async () => {
    const token = await auth.createSessionToken(TEST_SECRET, { role: 'admin' })
    const response = await request('/api/admin/me', { headers: cookie(token) })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ admin: true, role: 'admin' })
  })

  it('keeps public booking lookup unauthenticated', async () => {
    await seedBooking()
    expect((await request('/api/bookings/TEST-PUB1')).status).toBe(200)
  })
})

describe('admin login', () => {
  const login = (password: string) => request('/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: runtimeConfig.adminEmail, password }),
  })

  it('returns 401 for a wrong password', async () => {
    expect((await login('not-the-password')).status).toBe(401)
  })

  it('sets an httpOnly v2 session cookie for the correct password', async () => {
    const response = await login(TEST_PASSWORD)
    expect(response.status).toBe(200)
    const setCookie = response.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain('villa_admin=v2.')
    expect(setCookie).toMatch(/HttpOnly/i)
  })

  it('returns 503 when the password hash is not configured', async () => {
    const original = runtimeConfig.adminPasswordHash
    runtimeConfig.adminPasswordHash = ''
    try {
      expect((await login(TEST_PASSWORD)).status).toBe(503)
    }
    finally {
      runtimeConfig.adminPasswordHash = original
    }
  })

  it('verifies PBKDF2 hashes and fails closed on malformed values', async () => {
    const stored = hashPassword(TEST_PASSWORD)
    expect(await auth.verifyAdminPassword(TEST_PASSWORD, stored)).toBe(true)
    expect(await auth.verifyAdminPassword('wrong-password', stored)).toBe(false)
    expect(await auth.verifyAdminPassword(TEST_PASSWORD, 'plaintext-password')).toBe(false)
    expect(await auth.verifyAdminPassword(TEST_PASSWORD, 'pbkdf2-sha256$1$aa$bb')).toBe(false)
  })

  it('accepts the 100.000 iteration cap and rejects anything above it', async () => {
    const atCap = hashPassword(TEST_PASSWORD, 100_000)
    expect(await auth.verifyAdminPassword(TEST_PASSWORD, atCap)).toBe(true)

    // Workers Web Crypto throws above 100.000; the verifier must fail closed
    // instead of calling deriveBits with an unsupported count.
    for (const iterations of [100_001, 210_000]) {
      const overCap = `pbkdf2-sha256$${iterations}$${TEST_SALT_HEX}$${'0'.repeat(64)}`
      expect(await auth.verifyAdminPassword(TEST_PASSWORD, overCap)).toBe(false)
    }
  })
})

describe('public booking sanitization', () => {
  it('never returns email, phone, notes, guest name, or internal id', async () => {
    await seedBooking()
    const response = await request('/api/bookings/TEST-PUB1')
    const body = await response.json() as Record<string, any>

    expect(response.status).toBe(200)
    expect(body.code).toBe('TEST-PUB1')
    expect(body.status).toBe('pending_payment')
    expect(body.checkIn).toBe('2027-02-10')
    expect(body.checkOut).toBe('2027-02-12')
    expect(body.villa.name).toBeTruthy()
    expect(body.paymentExpiresAt).toBeTruthy()

    for (const field of [
      'guestEmail',
      'guestPhone',
      'guestName',
      'notes',
      'email',
      'phone',
      'id',
    ]) {
      expect(body).not.toHaveProperty(field)
    }
    const serialized = JSON.stringify(body)
    expect(serialized).not.toContain('tamu@example.com')
    expect(serialized).not.toContain('08123456789')
    expect(serialized).not.toContain('catatan internal tamu')
  })

  it('sanitizes payment and cancellation responses too', async () => {
    await seedBooking({ code: 'TEST-PAY1' })
    const paid = await request('/api/bookings/TEST-PAY1/pay', { method: 'POST' })
    const paidBody = await paid.json() as Record<string, any>
    expect(paid.status).toBe(200)
    expect(paidBody.status).toBe('confirmed')

    await seedBooking({ code: 'TEST-CAN1' })
    const cancelled = await request('/api/bookings/TEST-CAN1/cancel', { method: 'POST' })
    const cancelledBody = await cancelled.json() as Record<string, any>
    expect(cancelled.status).toBe(200)
    expect(cancelledBody.status).toBe('cancelled')

    for (const body of [paidBody, cancelledBody]) {
      for (const field of ['guestEmail', 'guestPhone', 'guestName', 'notes', 'email', 'phone', 'id']) {
        expect(body).not.toHaveProperty(field)
      }
      expect(JSON.stringify(body)).not.toContain('tamu@example.com')
      expect(JSON.stringify(body)).not.toContain('08123456789')
      expect(JSON.stringify(body)).not.toContain('catatan internal tamu')
    }
  })

  it('never exposes the conflicting booking code on the public availability endpoint', async () => {
    await seedBooking({
      code: 'SECRET-CONFLICT',
      checkIn: '2027-03-10',
      checkOut: '2027-03-12',
    })

    const response = await request('/api/villas/1/availability?checkIn=2027-03-11&checkOut=2027-03-13')
    const body = await response.json() as Record<string, any>

    expect(response.status).toBe(200)
    expect(body.available).toBe(false)
    expect(body.conflict).toEqual({ checkIn: '2027-03-10', checkOut: '2027-03-12' })
    expect(JSON.stringify(body)).not.toContain('SECRET-CONFLICT')
  })

  it('keeps full guest data on the admin endpoint', async () => {
    await seedBooking()
    const token = await auth.createSessionToken(TEST_SECRET, { role: 'admin' })
    const response = await request('/api/admin/bookings', { headers: cookie(token) })
    const body = await response.json() as { items: Array<Record<string, any>>, total: number }

    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(1)
    expect(body.total).toBe(1)
    expect(body.items[0]).toMatchObject({
      guestEmail: 'tamu@example.com',
      guestPhone: '08123456789',
      notes: 'catatan internal tamu',
      guestName: 'Tamu Uji',
    })
  })
})

describe('session invalidation', () => {
  it('mints versioned v2 tokens', async () => {
    const token = await auth.createSessionToken(TEST_SECRET, { role: 'admin' })
    expect(token.startsWith('v2.')).toBe(true)
  })

  it('rejects a token signed with a rotated secret', async () => {
    const token = await auth.createSessionToken(TEST_SECRET, { role: 'admin' })
    expect(await auth.verifySessionToken(TEST_SECRET, token)).not.toBeNull()
    expect(await auth.verifySessionToken(OTHER_SECRET, token)).toBeNull()
  })

  it('logout-all revokes every session, including the caller\'s own', async () => {
    const token = await auth.createSessionToken(TEST_SECRET, { role: 'admin' })
    expect((await request('/api/admin/protected', { headers: cookie(token) })).status).toBe(200)

    const response = await request('/api/admin/logout-all', { method: 'POST', headers: cookie(token) })
    expect(response.status).toBe(200)

    expect((await request('/api/admin/protected', { headers: cookie(token) })).status).toBe(401)
  })

  it('rejects sessions issued before the revocation watermark', async () => {
    const oldToken = await auth.createSessionToken(TEST_SECRET, { role: 'admin', iat: Date.now() - 60_000 })
    await db.update(authState).set({ sessionsValidAfter: new Date().toISOString() }).where(eq(authState.id, 1))
    expect((await request('/api/admin/protected', { headers: cookie(oldToken) })).status).toBe(401)
  })
})
