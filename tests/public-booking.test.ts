import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '../server/database/schema'
import { bookings } from '../server/database/schema'
import type { AppDB } from '../server/utils/db'
import { applyMigrations } from './helpers/migrations'

/**
 * Calls the real public handler (`GET /api/bookings/:code`) against an
 * isolated D1 database and asserts that a code holder can never receive
 * another guest's raw contact details or private notes.
 */
let proxy: any
let db: AppDB
let persistDir: string
let handler: (event: any) => Promise<any>

const SECRET_NOTE = 'Jemput di Jalan Rahasia Nomor 5, gerbang hitam'
const GUEST_EMAIL = 'budi.santoso@example.com'
const GUEST_PHONE = '081234567890'

beforeAll(async () => {
  persistDir = mkdtempSync(join(tmpdir(), 'villa-public-'))
  const { getPlatformProxy } = await import('wrangler') as any
  proxy = await getPlatformProxy({
    configPath: resolve(process.cwd(), 'wrangler.jsonc'),
    persist: { path: persistDir },
  })

  const d1 = proxy.env.DB
  await applyMigrations(d1)

  db = drizzle(d1, { schema }) as unknown as AppDB

  // The handler relies on Nitro auto-imports; provide them explicitly.
  vi.stubGlobal('defineEventHandler', (h: unknown) => h)
  vi.stubGlobal('useDB', () => db)
  handler = (await import('../server/api/bookings/[code].get')).default as any
})

afterAll(async () => {
  vi.unstubAllGlobals()
  await proxy?.dispose()
  if (persistDir) rmSync(persistDir, { recursive: true, force: true })
})

beforeEach(async () => {
  await db.delete(bookings)
})

async function seedBooking(code = 'VB-ABC123') {
  return db.insert(bookings).values({
    code,
    villaId: 1,
    guestName: 'Budi Santoso',
    guestEmail: GUEST_EMAIL,
    guestPhone: GUEST_PHONE,
    checkIn: '2027-02-10',
    checkOut: '2027-02-12',
    guests: 2,
    nights: 2,
    totalPrice: 1_700_000,
    status: 'pending_payment',
    notes: SECRET_NOTE,
    paymentExpiresAt: new Date(Date.now() + 60_000).toISOString(),
  }).returning().get()
}

function eventFor(code: string) {
  return { context: { params: { code } } }
}

describe('GET /api/bookings/:code (public)', () => {
  it('masks email and phone, and never returns notes', async () => {
    await seedBooking()
    const result = await handler(eventFor('VB-ABC123'))
    const json = JSON.stringify(result)

    expect(result.guestEmail).toBe(`${GUEST_EMAIL[0]}${'*'.repeat('budi.santoso'.length - 1)}@example.com`)
    expect(result.guestPhone).toBe('0812*****890')
    expect(result).not.toHaveProperty('notes')

    expect(json).not.toContain(GUEST_EMAIL)
    expect(json).not.toContain(GUEST_PHONE)
    expect(json).not.toContain(SECRET_NOTE)
  })

  it('returns only the allowlisted booking fields (plus the villa)', async () => {
    await seedBooking()
    const result = await handler(eventFor('VB-ABC123'))

    expect(Object.keys(result).sort()).toEqual([
      'checkIn',
      'checkOut',
      'code',
      'createdAt',
      'guestEmail',
      'guestName',
      'guestPhone',
      'guests',
      'id',
      'nights',
      'paidAt',
      'paymentExpiresAt',
      'status',
      'totalPrice',
      'villa',
      'villaId',
    ])
    expect(result.villa).toBeTruthy()
  })

  it('is case-insensitive on the code and 404s for unknown codes', async () => {
    await seedBooking()
    const lower = await handler(eventFor('vb-abc123'))
    expect(lower.code).toBe('VB-ABC123')

    await expect(handler(eventFor('VB-NOPE00'))).rejects.toMatchObject({ statusCode: 404 })
  })
})
