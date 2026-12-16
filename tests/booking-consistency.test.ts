import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { and, eq, inArray } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { createApp, createRouter, defineEventHandler, toNodeListener } from 'h3'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '../server/database/schema'
import { bookings } from '../server/database/schema'
import type { AppDB } from '../server/utils/db'

/**
 * Proves the booking write paths are atomic against a real (isolated) local D1:
 * - two simultaneous create requests for the same villa/dates => one 409
 * - confirming an EXPIRED/CANCELLED booking is rejected and does not mutate it
 */
const TEST_SECRET = 'test-session-secret-with-more-than-32-chars'
const STAY = { checkIn: '2027-06-10', checkOut: '2027-06-12' }

let proxy: any
let db: AppDB
let persistDir: string
let server: Server
let baseUrl: string
let auth: typeof import('../server/utils/auth')
let sequence = 0

function splitStatements(sql: string): string[] {
  return sql
    .replace(/^\s*--.*$/gm, '')
    .split(/;\s*(?:\n|$)/)
    .map(statement => statement.trim())
    .filter(Boolean)
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${baseUrl}${path}`, init)
}

function json(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }
}

async function createBookingRequest(overrides: Record<string, unknown> = {}): Promise<Response> {
  return request('/api/bookings', json({
    villaId: 1,
    guestName: 'Tamu Uji',
    guestEmail: 'tamu@example.com',
    guestPhone: '08123456789',
    guests: 1,
    ...STAY,
    ...overrides,
  }))
}

async function seedBooking(overrides: Partial<typeof bookings.$inferInsert> = {}) {
  sequence++
  return db.insert(bookings).values({
    code: `CONSIST-${sequence}`,
    villaId: 1,
    guestName: 'Tamu Uji',
    guestEmail: 'tamu@example.com',
    guestPhone: '08123456789',
    checkIn: '2027-07-10',
    checkOut: '2027-07-12',
    guests: 1,
    nights: 2,
    totalPrice: 1_700_000,
    status: 'pending_payment',
    paymentExpiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    ...overrides,
  }).returning().get()
}

beforeAll(async () => {
  persistDir = mkdtempSync(join(tmpdir(), 'villa-consistency-d1-'))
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
    for (const statement of splitStatements(readFileSync(join(migrationsDir, file), 'utf8'))) {
      await d1.prepare(statement).run()
    }
  }

  db = drizzle(d1, { schema }) as unknown as AppDB

  vi.stubGlobal('useRuntimeConfig', () => ({
    adminEmail: 'admin@test.local',
    adminPasswordHash: 'not-used-in-this-test',
    sessionSecret: TEST_SECRET,
    telegramBotToken: '',
    telegramChatId: '',
  }))
  vi.stubGlobal('useDB', () => db)
  vi.stubGlobal('defineEventHandler', defineEventHandler)

  auth = await import('../server/utils/auth')
  const createBooking = (await import('../server/api/bookings/index.post')).default
  const payBooking = (await import('../server/api/bookings/[code]/pay.post')).default
  const adminPatch = (await import('../server/api/admin/bookings/[id].patch')).default

  const router = createRouter()
  router.post('/api/bookings', createBooking)
  router.post('/api/bookings/:code/pay', payBooking)
  router.patch('/api/admin/bookings/:id', adminPatch)

  const app = createApp()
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
})

describe('atomic anti-overlap insert', () => {
  it('accepts exactly one of two simultaneous bookings for the same dates', async () => {
    const [first, second] = await Promise.all([
      createBookingRequest(),
      createBookingRequest(),
    ])
    const statuses = [first.status, second.status].sort((a, b) => a - b)

    expect(statuses).toEqual([200, 409])

    const activeRows = await db
      .select()
      .from(bookings)
      .where(and(
        eq(bookings.villaId, 1),
        eq(bookings.checkIn, STAY.checkIn),
        eq(bookings.checkOut, STAY.checkOut),
        inArray(bookings.status, ['pending_payment', 'confirmed']),
      ))

    expect(activeRows).toHaveLength(1)
  })
})

describe('confirmation status guard', () => {
  it('rejects confirming an EXPIRED booking and keeps its status', async () => {
    const booking = await seedBooking({ status: 'expired', paymentExpiresAt: '2020-01-01T00:00:00.000Z' })

    const response = await request(`/api/bookings/${booking.code}/pay`, { method: 'POST' })
    expect(response.status).toBe(409)

    const row = await db.select().from(bookings).where(eq(bookings.id, booking.id)).get()
    expect(row?.status).toBe('expired')
  })

  it('rejects confirming a CANCELLED booking and keeps its status', async () => {
    const booking = await seedBooking({ status: 'cancelled' })

    const response = await request(`/api/bookings/${booking.code}/pay`, { method: 'POST' })
    expect(response.status).toBe(409)

    const row = await db.select().from(bookings).where(eq(bookings.id, booking.id)).get()
    expect(row?.status).toBe('cancelled')
  })

  it('rejects an admin confirmation of an EXPIRED booking', async () => {
    const booking = await seedBooking({ status: 'expired', paymentExpiresAt: '2020-01-01T00:00:00.000Z' })
    const token = await auth.createSessionToken(TEST_SECRET, { role: 'admin' })

    const response = await request(`/api/admin/bookings/${booking.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: `villa_admin=${token}` },
      body: JSON.stringify({ status: 'confirmed' }),
    })
    expect(response.status).toBe(409)

    const row = await db.select().from(bookings).where(eq(bookings.id, booking.id)).get()
    expect(row?.status).toBe('expired')
  })

  it('allows only one of two concurrent admin reopens for overlapping dates', async () => {
    const first = await seedBooking({ status: 'cancelled', ...STAY })
    const second = await seedBooking({ status: 'cancelled', ...STAY })
    const token = await auth.createSessionToken(TEST_SECRET, { role: 'admin' })
    const patch = (bookingId: number) => request(`/api/admin/bookings/${bookingId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: `villa_admin=${token}` },
      body: JSON.stringify({ status: 'pending_payment' }),
    })

    const responses = await Promise.all([patch(first.id), patch(second.id)])
    expect(responses.map(response => response.status).sort((a, b) => a - b)).toEqual([200, 409])

    const activeRows = await db
      .select()
      .from(bookings)
      .where(and(
        eq(bookings.villaId, 1),
        eq(bookings.checkIn, STAY.checkIn),
        eq(bookings.checkOut, STAY.checkOut),
        inArray(bookings.status, ['pending_payment', 'confirmed']),
      ))
    expect(activeRows).toHaveLength(1)
  })
})
