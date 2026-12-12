import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import * as schema from '../server/database/schema'
import { bookings } from '../server/database/schema'
import { bookingWriteFailure, expireStaleBookings, findConflictingBooking } from '../server/utils/bookings'
import type { AppDB } from '../server/utils/db'
import { applyMigrations } from './helpers/migrations'

/**
 * Runs the real migration SQL against an isolated local D1 database, then
 * exercises the overlap/expiry queries that protect against double booking.
 */
let proxy: any
let db: AppDB
let persistDir: string
let sequence = 0

const STAY = { checkIn: '2027-01-10', checkOut: '2027-01-12' }

beforeAll(async () => {
  persistDir = mkdtempSync(join(tmpdir(), 'villa-d1-'))
  const { getPlatformProxy } = await import('wrangler') as any
  proxy = await getPlatformProxy({
    configPath: resolve(process.cwd(), 'wrangler.jsonc'),
    persist: { path: persistDir },
  })

  const d1 = proxy.env.DB
  await applyMigrations(d1)

  db = drizzle(d1, { schema }) as unknown as AppDB
})

afterAll(async () => {
  await proxy?.dispose()
  if (persistDir) rmSync(persistDir, { recursive: true, force: true })
})

beforeEach(async () => {
  await db.delete(bookings)
})

async function createBooking(overrides: Partial<typeof bookings.$inferInsert> = {}) {
  sequence++
  return db.insert(bookings).values({
    code: `TEST-${sequence}`,
    villaId: 1,
    guestName: 'Tamu Uji',
    guestEmail: 'tamu@example.com',
    guestPhone: '08123456789',
    checkIn: STAY.checkIn,
    checkOut: STAY.checkOut,
    guests: 1,
    nights: 2,
    totalPrice: 1_700_000,
    status: 'pending_payment',
    paymentExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    ...overrides,
  }).returning().get()
}

describe('double-booking guard', () => {
  it('blocks an overlapping pending booking', async () => {
    await createBooking()
    expect(await findConflictingBooking(db, 1, '2027-01-11', '2027-01-13')).not.toBeNull()
  })

  it('blocks a fully contained range', async () => {
    await createBooking()
    expect(await findConflictingBooking(db, 1, '2027-01-10', '2027-01-11')).not.toBeNull()
  })

  it('allows back-to-back stays', async () => {
    await createBooking()
    expect(await findConflictingBooking(db, 1, '2027-01-12', '2027-01-14')).toBeNull()
    expect(await findConflictingBooking(db, 1, '2027-01-08', '2027-01-10')).toBeNull()
  })

  it('does not block another villa', async () => {
    await createBooking()
    expect(await findConflictingBooking(db, 2, '2027-01-11', '2027-01-13')).toBeNull()
  })

  it('ignores cancelled bookings', async () => {
    await createBooking({ status: 'cancelled' })
    expect(await findConflictingBooking(db, 1, '2027-01-11', '2027-01-13')).toBeNull()
  })

  it('ignores pending bookings past their 15-minute deadline', async () => {
    await createBooking({ paymentExpiresAt: '2020-01-01T00:00:00.000Z' })
    expect(await findConflictingBooking(db, 1, '2027-01-11', '2027-01-13')).toBeNull()
  })

  it('still blocks confirmed bookings without an active deadline', async () => {
    await createBooking({ status: 'confirmed', paymentExpiresAt: null })
    expect(await findConflictingBooking(db, 1, '2027-01-11', '2027-01-13')).not.toBeNull()
  })

  it('expires stale pending bookings and frees the dates', async () => {
    const booking = await createBooking({ paymentExpiresAt: '2020-01-01T00:00:00.000Z' })
    await expireStaleBookings(db)

    const row = await db.select().from(bookings).where(eq(bookings.id, booking.id)).get()
    expect(row?.status).toBe('expired')
    expect(await findConflictingBooking(db, 1, '2027-01-11', '2027-01-13')).toBeNull()
  })

  it('expires pending bookings that have no deadline', async () => {
    const booking = await createBooking({ paymentExpiresAt: null })
    expect(await findConflictingBooking(db, 1, '2027-01-11', '2027-01-13')).toBeNull()

    await expireStaleBookings(db)

    const row = await db.select().from(bookings).where(eq(bookings.id, booking.id)).get()
    expect(row?.status).toBe('expired')
  })

  it('keeps unexpired pending bookings intact when expiring', async () => {
    const booking = await createBooking()
    await expireStaleBookings(db)

    const row = await db.select().from(bookings).where(eq(bookings.id, booking.id)).get()
    expect(row?.status).toBe('pending_payment')
  })
})

/**
 * These tests do not call findConflictingBooking at all: the database triggers
 * from 10002_booking_overlap_guard.sql must reject the write on their own.
 */
describe('database-level (atomic) double-booking guard', () => {
  async function countBookings() {
    const rows = await db.select({ id: bookings.id }).from(bookings)
    return rows.length
  }

  it('rejects an overlapping INSERT that bypasses the API check', async () => {
    await createBooking()
    const error = await createBooking({ checkIn: '2027-01-11', checkOut: '2027-01-13' })
      .then(() => null, (err: unknown) => err)
    expect(bookingWriteFailure(error)).toBe('overlap')
    expect(await countBookings()).toBe(1)
  })

  it('rejects a raw D1 INSERT (no application code involved)', async () => {
    await createBooking()
    const d1 = proxy.env.DB as D1Database
    const error = await d1.prepare(`
      INSERT INTO bookings
        (code, villa_id, guest_name, guest_email, guest_phone, check_in, check_out,
         guests, nights, total_price, status, payment_expires_at)
      VALUES ('RAW-1', 1, 'Tamu', 't@example.com', '0812', '2027-01-11', '2027-01-13',
              1, 2, 100, 'confirmed', NULL)
    `).run().then(() => null, (err: unknown) => err)

    expect(bookingWriteFailure(error)).toBe('overlap')
    expect(String(error)).toMatch(/booking_overlap/i)
    expect(await countBookings()).toBe(1)
  })

  it('lets exactly one of 8 simultaneous inserts win the dates', async () => {
    const attempts = 8
    const results = await Promise.allSettled(
      Array.from({ length: attempts }, (_, index) => createBooking({
        code: `RACE-${index}`,
        paymentExpiresAt: new Date(Date.now() + 120_000).toISOString(),
      })),
    )

    const won = results.filter(result => result.status === 'fulfilled')
    const lost = results.filter(result => result.status === 'rejected') as PromiseRejectedResult[]

    expect(won).toHaveLength(1)
    expect(lost).toHaveLength(attempts - 1)
    for (const result of lost) {
      expect(bookingWriteFailure(result.reason)).toBe('overlap')
    }
    expect(await countBookings()).toBe(1)
  })

  it('rejects an admin status change that would create an overlap', async () => {
    const cancelled = await createBooking({ code: 'ADMIN-CANCELLED', status: 'cancelled' })
    await createBooking({ code: 'ADMIN-ACTIVE', checkIn: '2027-01-11', checkOut: '2027-01-13' })

    const error = await db
      .update(bookings)
      .set({ status: 'confirmed' })
      .where(eq(bookings.id, cancelled.id))
      .then(() => null, (err: unknown) => err)

    expect(bookingWriteFailure(error)).toBe('overlap')

    const row = await db.select().from(bookings).where(eq(bookings.id, cancelled.id)).get()
    expect(row?.status).toBe('cancelled')
  })

  it('rejects an inverted date range on a stay that would hold the dates', async () => {
    const error = await createBooking({ checkIn: '2027-01-12', checkOut: '2027-01-10' })
      .then(() => null, (err: unknown) => err)
    expect(bookingWriteFailure(error)).toBe('invalid_range')
  })

  it('still allows back-to-back, other villas and cancelled stays', async () => {
    await createBooking({ code: 'KEEP-1' })
    await expect(createBooking({ code: 'AFTER', checkIn: '2027-01-12', checkOut: '2027-01-14' })).resolves.toBeTruthy()
    await expect(createBooking({ code: 'BEFORE', checkIn: '2027-01-08', checkOut: '2027-01-10' })).resolves.toBeTruthy()
    await expect(createBooking({ code: 'OTHER-VILLA', villaId: 2 })).resolves.toBeTruthy()
    await expect(createBooking({ code: 'CANCELLED', status: 'cancelled' })).resolves.toBeTruthy()
    expect(await countBookings()).toBe(5)
  })

  it('still frees the dates once the payment window has passed', async () => {
    // A pending booking whose deadline already passed does not hold the villa,
    // so the trigger must allow the next guest to book the same dates.
    await createBooking({ code: 'STALE', paymentExpiresAt: '2020-01-01T00:00:00.000Z' })
    await expect(createBooking({ code: 'FRESH' })).resolves.toBeTruthy()
    expect(await countBookings()).toBe(2)
  })
})
