import { pbkdf2Sync } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { bookings, villas, villaImages } from '../server/database/schema'
import type { AppDB } from '../server/utils/db'
import { createSessionToken } from '../server/utils/auth'
import { addDaysISO, todayISO } from '../shared/utils/dates'
import { createTestDatabase } from './helpers/d1'
import { createHandlerClient } from './helpers/h3'
import { setTestConfig, setTestDb } from './helpers/nitro'
import bookingGetHandler from '../server/api/bookings/[code].get'
import bookingCreateHandler from '../server/api/bookings/index.post'
import payHandler from '../server/api/bookings/[code]/pay.post'
import cancelHandler from '../server/api/bookings/[code]/cancel.post'
import availabilityHandler from '../server/api/villas/[id]/availability.get'
import loginHandler from '../server/api/admin/login.post'
import adminBookingsHandler from '../server/api/admin/bookings/index.get'
import adminDashboardHandler from '../server/api/admin/dashboard.get'
import imageAddHandler from '../server/api/admin/villas/[id]/images/index.post'
import imagePatchHandler from '../server/api/admin/villas/[id]/images/[imageId].patch'
import imageDeleteHandler from '../server/api/admin/villas/[id]/images/[imageId].delete'
import type {
  AdminBookingsResponse,
  AdminDashboardResponse,
  AvailabilityResponse,
  PublicBooking,
} from '../shared/types/api'

const ADMIN_EMAIL = 'owner@example.com'
const ADMIN_PASSWORD = 'strong-password-987'
const SESSION_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
const SALT_HEX = '00112233445566778899aabbccddeeff'

function hashPassword(password: string): string {
  const hash = pbkdf2Sync(password, Buffer.from(SALT_HEX, 'hex'), 10_000, 32, 'sha256')
  return `pbkdf2-sha256$10000$${SALT_HEX}$${hash.toString('hex')}`
}

let db: AppDB
let closeDb: (() => Promise<void>) | undefined
let sequence = 0
let ipCounter = 0

function nextIp(): string {
  ipCounter++
  return `198.51.${Math.floor(ipCounter / 250) % 250}.${(ipCounter % 250) + 1}`
}

function postJson(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }
}

async function adminCookie(): Promise<string> {
  const token = await createSessionToken(SESSION_SECRET, { role: 'admin' })
  return `villa_admin=${token}`
}

async function createBooking(overrides: Partial<typeof bookings.$inferInsert> = {}) {
  sequence++
  const checkIn = overrides.checkIn ?? addDaysISO(todayISO(), 10 + sequence)
  const checkOut = overrides.checkOut ?? addDaysISO(checkIn, 2)
  return db.insert(bookings).values({
    code: `TEST-${sequence}`,
    villaId: 1,
    guestName: 'Tamu Uji',
    guestEmail: 'tamu@example.com',
    guestPhone: '081234567890',
    checkIn,
    checkOut,
    guests: 1,
    nights: 2,
    totalPrice: 1_700_000,
    status: 'pending_payment',
    paymentExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    ...overrides,
  }).returning().get()
}

beforeAll(async () => {
  const testDb = await createTestDatabase()
  db = testDb.db
  closeDb = testDb.close
  setTestDb(db)
  setTestConfig({
    adminEmail: ADMIN_EMAIL,
    adminPasswordHash: hashPassword(ADMIN_PASSWORD),
    sessionSecret: SESSION_SECRET,
    telegramBotToken: '',
    telegramChatId: '',
  })
})

afterAll(async () => {
  await closeDb?.()
})

beforeEach(async () => {
  await db.delete(bookings)
  await db.run(sql`DELETE FROM rate_limits`)
})

describe('public booking lookup handler', () => {
  it('returns a whitelisted booking shape without contact details or notes', async () => {
    const booking = await createBooking({
      guestName: 'Tamu Rahasia',
      guestEmail: 'tamu@example.com',
      guestPhone: '081234567890',
      notes: 'Catatan pribadi',
    })
    const request = createHandlerClient(bookingGetHandler, { params: { code: booking.code } })
    const response = await request(`/api/bookings/${booking.code}`, {
      headers: { 'cf-connecting-ip': nextIp() },
    })
    expect(response.status).toBe(200)
    const body = await response.json() as PublicBooking & Record<string, unknown>
    expect(body.code).toBe(booking.code)
    expect(body.villa?.name).toBeTruthy()
    for (const field of ['guestEmail', 'guestPhone', 'guestName', 'notes', 'id']) {
      expect(body).not.toHaveProperty(field)
    }
  })

  it('reports a past-deadline pending booking as expired', async () => {
    const booking = await createBooking({ paymentExpiresAt: '2020-01-01T00:00:00.000Z' })
    const request = createHandlerClient(bookingGetHandler, { params: { code: booking.code } })
    const response = await request(`/api/bookings/${booking.code}`, {
      headers: { 'cf-connecting-ip': nextIp() },
    })
    expect(response.status).toBe(200)
    const body = await response.json() as PublicBooking
    expect(body.status).toBe('expired')
  })
})

describe('payment and cancel handlers', () => {
  it('pays a pending booking once and is idempotent', async () => {
    const booking = await createBooking()
    const pay = createHandlerClient(payHandler, { params: { code: booking.code } })
    const first = await pay(`/api/bookings/${booking.code}/pay`, postJson({}, { 'cf-connecting-ip': nextIp() }))
    expect(first.status).toBe(200)
    const paid = await first.json() as PublicBooking
    expect(paid.status).toBe('confirmed')
    expect(paid.paidAt).toMatch(/Z$/)

    const second = await pay(`/api/bookings/${booking.code}/pay`, postJson({}, { 'cf-connecting-ip': nextIp() }))
    expect(second.status).toBe(200)
    expect((await second.json() as PublicBooking).status).toBe('confirmed')
  })

  it('blocks cancel after pay and pay after cancel', async () => {
    const paidBooking = await createBooking()
    const pay = createHandlerClient(payHandler, { params: { code: paidBooking.code } })
    await pay(`/api/bookings/${paidBooking.code}/pay`, postJson({}, { 'cf-connecting-ip': nextIp() }))
    const cancelPaid = createHandlerClient(cancelHandler, { params: { code: paidBooking.code } })
    const cancelPaidResponse = await cancelPaid(`/api/bookings/${paidBooking.code}/cancel`, postJson({}, { 'cf-connecting-ip': nextIp() }))
    expect(cancelPaidResponse.status).toBe(409)

    const cancelledBooking = await createBooking()
    const cancel = createHandlerClient(cancelHandler, { params: { code: cancelledBooking.code } })
    const cancelResponse = await cancel(`/api/bookings/${cancelledBooking.code}/cancel`, postJson({}, { 'cf-connecting-ip': nextIp() }))
    expect(cancelResponse.status).toBe(200)
    expect((await cancelResponse.json() as PublicBooking).status).toBe('cancelled')

    const payCancelled = createHandlerClient(payHandler, { params: { code: cancelledBooking.code } })
    const payCancelledResponse = await payCancelled(`/api/bookings/${cancelledBooking.code}/pay`, postJson({}, { 'cf-connecting-ip': nextIp() }))
    expect(payCancelledResponse.status).toBe(409)
  })

  it('rejects paying an expired booking and keeps it expired', async () => {
    const booking = await createBooking({ paymentExpiresAt: '2020-01-01T00:00:00.000Z' })
    const pay = createHandlerClient(payHandler, { params: { code: booking.code } })
    const response = await pay(`/api/bookings/${booking.code}/pay`, postJson({}, { 'cf-connecting-ip': nextIp() }))
    expect(response.status).toBe(409)
    const row = await db.select().from(bookings).where(sql`${bookings.id} = ${booking.id}`).get()
    expect(row?.status).toBe('expired')
  })
})

describe('booking creation and availability handlers', () => {
  it('returns 409 without leaking the conflicting booking code', async () => {
    const existing = await createBooking({ code: 'SECRET-CODE', checkIn: '2027-05-01', checkOut: '2027-05-03' })
    const request = createHandlerClient(bookingCreateHandler)
    const response = await request('/api/bookings', postJson({
      villaId: 1,
      guestName: 'Tamu Baru',
      guestEmail: 'baru@example.com',
      guestPhone: '081234567890',
      checkIn: '2027-05-02',
      checkOut: '2027-05-04',
      guests: 1,
    }, { 'cf-connecting-ip': nextIp() }))
    expect(response.status).toBe(409)
    const text = await response.text()
    expect(text).not.toContain(existing.code)
  })

  it('enforces the per-email active pending cap', async () => {
    await createBooking({ guestEmail: 'cap@example.com', checkIn: '2027-06-01', checkOut: '2027-06-03' })
    await createBooking({ guestEmail: 'cap@example.com', checkIn: '2027-06-10', checkOut: '2027-06-12' })
    const request = createHandlerClient(bookingCreateHandler)
    const response = await request('/api/bookings', postJson({
      villaId: 1,
      guestName: 'Tamu Cap',
      guestEmail: 'cap@example.com',
      guestPhone: '081234567890',
      checkIn: '2027-06-20',
      checkOut: '2027-06-22',
      guests: 1,
    }, { 'cf-connecting-ip': nextIp() }))
    expect(response.status).toBe(429)
  })

  it('returns only date ranges for availability conflicts and rejects past dates', async () => {
    const existing = await createBooking({ code: 'SECRET-AVAIL', checkIn: '2027-07-01', checkOut: '2027-07-03' })
    const request = createHandlerClient(availabilityHandler, { params: { id: '1' } })
    const conflictResponse = await request('/api/villas/1/availability?checkIn=2027-07-02&checkOut=2027-07-04', {
      headers: { 'cf-connecting-ip': nextIp() },
    })
    expect(conflictResponse.status).toBe(200)
    const body = await conflictResponse.json() as AvailabilityResponse
    expect(body.available).toBe(false)
    expect(body.conflict).toEqual({ checkIn: '2027-07-01', checkOut: '2027-07-03' })
    expect(JSON.stringify(body)).not.toContain(existing.code)

    const pastResponse = await request('/api/villas/1/availability?checkIn=2020-01-01&checkOut=2020-01-03', {
      headers: { 'cf-connecting-ip': nextIp() },
    })
    expect(pastResponse.status).toBe(400)
  })

  it('uses the edge rate-limit binding when available without writing D1', async () => {
    const request = createHandlerClient(availabilityHandler, {
      params: { id: '1' },
      eventContext: {
        cloudflare: {
          env: {
            PUBLIC_RATE_LIMIT: {
              limit: async () => ({ success: false }),
            },
          },
        },
      },
    })
    const response = await request('/api/villas/1/availability?checkIn=2027-08-01&checkOut=2027-08-03', {
      headers: { 'cf-connecting-ip': nextIp() },
    })
    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('60')
    const row = await db.get<{ count: number }>(sql`SELECT COUNT(*) AS count FROM rate_limits`)
    expect(Number(row?.count ?? 0)).toBe(0)
  })
})

describe('admin auth and paginated bookings handler', () => {
  it('rate-limits repeated login failures and logs in successfully', async () => {
    const login = createHandlerClient(loginHandler)
    const ip = nextIp()
    for (let i = 0; i < 10; i++) {
      const response = await login('/api/admin/login', postJson({ email: ADMIN_EMAIL, password: 'wrong' }, { 'cf-connecting-ip': ip }))
      expect(response.status).toBe(401)
    }
    const blocked = await login('/api/admin/login', postJson({ email: ADMIN_EMAIL, password: 'wrong' }, { 'cf-connecting-ip': ip }))
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)

    const ok = await login('/api/admin/login', postJson({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, { 'cf-connecting-ip': nextIp() }))
    expect(ok.status).toBe(200)
    const cookie = ok.headers.get('set-cookie')?.split(';')[0] ?? ''
    expect(cookie).toContain('villa_admin=v2.')

    const list = createHandlerClient(adminBookingsHandler)
    const unauthorized = await list('/api/admin/bookings', { headers: { 'cf-connecting-ip': nextIp() } })
    expect(unauthorized.status).toBe(401)
    const authorized = await list('/api/admin/bookings', { headers: { cookie, 'cf-connecting-ip': nextIp() } })
    expect(authorized.status).toBe(200)
    const body = await authorized.json() as AdminBookingsResponse
    expect(Array.isArray(body.items)).toBe(true)
  })

  it('paginates, filters, and searches on the server', async () => {
    const first = await createBooking({ code: 'PAGE-A', guestName: 'Alpha Guest', checkIn: '2027-09-01', checkOut: '2027-09-03' })
    await createBooking({ code: 'PAGE-B', guestName: 'Beta Guest', checkIn: '2027-09-05', checkOut: '2027-09-07', status: 'confirmed' })
    await createBooking({ code: 'PAGE-C', guestName: 'Gamma Guest', checkIn: '2027-09-10', checkOut: '2027-09-12' })
    const cookie = await adminCookie()
    const list = createHandlerClient(adminBookingsHandler)

    const page1 = await list('/api/admin/bookings?limit=2&page=1', { headers: { cookie, 'cf-connecting-ip': nextIp() } })
    expect(page1.status).toBe(200)
    const page1Body = await page1.json() as AdminBookingsResponse
    expect(page1Body.items).toHaveLength(2)
    expect(page1Body.total).toBe(3)
    expect(page1Body.stats.total).toBe(3)
    expect(page1Body.stats.confirmed).toBe(1)

    const page2 = await list('/api/admin/bookings?limit=2&page=2', { headers: { cookie, 'cf-connecting-ip': nextIp() } })
    const page2Body = await page2.json() as AdminBookingsResponse
    expect(page2Body.items).toHaveLength(1)

    const search = await list('/api/admin/bookings?search=Alpha', { headers: { cookie, 'cf-connecting-ip': nextIp() } })
    const searchBody = await search.json() as AdminBookingsResponse
    expect(searchBody.items.map(item => item.code)).toEqual([first.code])
    expect(searchBody.stats.total).toBe(1)

    const filtered = await list('/api/admin/bookings?status=confirmed', { headers: { cookie, 'cf-connecting-ip': nextIp() } })
    const filteredBody = await filtered.json() as AdminBookingsResponse
    expect(filteredBody.items.map(item => item.code)).toEqual(['PAGE-B'])
    expect(filteredBody.stats).toEqual({ total: 1, pending: 0, confirmed: 1, revenue: 1_700_000 })
  })
})

describe('admin dashboard handler', () => {
  it('aggregates stats, monthly revenue, and occupancy', async () => {
    const today = todayISO()
    await createBooking({
      code: 'DASH-CONF',
      status: 'confirmed',
      checkIn: today,
      checkOut: addDaysISO(today, 2),
      totalPrice: 2_000_000,
      paymentExpiresAt: null,
    })
    await createBooking({
      code: 'DASH-PEND',
      status: 'pending_payment',
      checkIn: addDaysISO(today, 5),
      checkOut: addDaysISO(today, 7),
      totalPrice: 1_700_000,
    })
    const cookie = await adminCookie()
    const dashboard = createHandlerClient(adminDashboardHandler)
    const response = await dashboard('/api/admin/dashboard', { headers: { cookie, 'cf-connecting-ip': nextIp() } })
    expect(response.status).toBe(200)
    const body = await response.json() as AdminDashboardResponse
    expect(body.stats).toEqual({ total: 2, pending: 1, confirmed: 1, revenue: 2_000_000 })
    expect(body.months).toHaveLength(6)
    expect(body.months[body.months.length - 1]?.total).toBe(2_000_000)
    expect(body.occupancy.capacity).toBe(150)
    expect(body.occupancy.nights).toBe(4)
    expect(body.occupancy.percent).toBe(Math.round((4 / 150) * 100))
    expect(body.recent).toHaveLength(2)
  })
})

describe('admin image batch endpoints', () => {
  it('adds, reorders, and deletes images with contiguous sort_order', async () => {
    const cookie = await adminCookie()
    const before = await db.select().from(villaImages).where(sql`${villaImages.villaId} = 1`).all()
    expect(before.length).toBeGreaterThan(0)

    const add = createHandlerClient(imageAddHandler, { params: { id: '1' } })
    const firstResponse = await add('/api/admin/villas/1/images', postJson({ url: '/images/villas/test-a.jpg', alt: 'A' }, { cookie, 'cf-connecting-ip': nextIp() }))
    expect(firstResponse.status).toBe(200)
    const first = await firstResponse.json() as { id: number, sortOrder: number }
    const secondResponse = await add('/api/admin/villas/1/images', postJson({ url: '/images/villas/test-b.jpg', alt: 'B' }, { cookie, 'cf-connecting-ip': nextIp() }))
    const second = await secondResponse.json() as { id: number, sortOrder: number }
    expect(second.sortOrder).toBe(first.sortOrder + 1)

    const patch = createHandlerClient(imagePatchHandler, { params: { id: '1', imageId: String(second.id) } })
    const moveResponse = await patch(`/api/admin/villas/1/images/${second.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie, 'cf-connecting-ip': nextIp() },
      body: JSON.stringify({ move: 'up' }),
    })
    expect(moveResponse.status).toBe(200)
    const afterMove = await db.select().from(villaImages).where(sql`${villaImages.villaId} = 1`).all()
    const sortedAfterMove = [...afterMove].sort((a, b) => a.sortOrder - b.sortOrder)
    expect(sortedAfterMove.map(item => item.id).indexOf(second.id))
      .toBe(sortedAfterMove.map(item => item.id).indexOf(first.id) - 1)

    const remove = createHandlerClient(imageDeleteHandler, { params: { id: '1', imageId: String(first.id) } })
    const deleteResponse = await remove(`/api/admin/villas/1/images/${first.id}`, {
      method: 'DELETE',
      headers: { cookie, 'cf-connecting-ip': nextIp() },
    })
    expect(deleteResponse.status).toBe(200)
    const afterDelete = await db.select().from(villaImages).where(sql`${villaImages.villaId} = 1`).all()
    const sortedAfterDelete = [...afterDelete].sort((a, b) => a.sortOrder - b.sortOrder)
    expect(sortedAfterDelete.map(item => item.sortOrder)).toEqual(sortedAfterDelete.map((_, index) => index))
    expect(afterDelete.length).toBe(before.length + 1)
  })
})

describe('seed sanity', () => {
  it('keeps the five seeded villas active', async () => {
    const rows = await db.select().from(villas).where(sql`${villas.active} = 1`).all()
    expect(rows).toHaveLength(5)
  })
})
