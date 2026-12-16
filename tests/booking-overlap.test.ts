import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { bookings, villaImages } from '../server/database/schema'
import type { Booking } from '../server/database/schema'
import {
  cancelBookingIfPending,
  confirmBookingIfPending,
  expireStaleBookings,
  findConflictingBooking,
  insertBookingIfAvailable,
} from '../server/utils/bookings'
import { consumeRateLimit } from '../server/utils/rate-limit'
import type { AppDB } from '../server/utils/db'
import { createTestDatabase } from './helpers/d1'

let closeDb: (() => Promise<void>) | undefined
let db: AppDB
let sequence = 0

const STAY = { checkIn: '2027-01-10', checkOut: '2027-01-12' }
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

beforeAll(async () => {
  const testDb = await createTestDatabase()
  db = testDb.db
  closeDb = testDb.close
})

afterAll(async () => {
  await closeDb?.()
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

function newBookingInput(code: string, checkIn = STAY.checkIn, checkOut = STAY.checkOut) {
  return {
    code,
    villaId: 1,
    guestName: 'Tamu Atomik',
    guestEmail: 'atomik@example.com',
    guestPhone: '08123456789',
    checkIn,
    checkOut,
    guests: 1,
    nights: 2,
    totalPrice: 1_700_000,
    notes: null,
    paymentExpiresAt: new Date(Date.now() + 60_000).toISOString(),
  }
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

describe('atomic booking writes', () => {
  it('inserts when free and returns null when overlapping', async () => {
    const first = await insertBookingIfAvailable(db, newBookingInput('ATOMIC-1'))
    expect(first?.code).toBe('ATOMIC-1')
    expect(first?.createdAt).toMatch(ISO_TIMESTAMP)

    const second = await insertBookingIfAvailable(db, newBookingInput('ATOMIC-2', '2027-01-11', '2027-01-13'))
    expect(second).toBeNull()
  })

  it('lets exactly one of two concurrent overlapping inserts win', async () => {
    const results = await Promise.all([
      insertBookingIfAvailable(db, newBookingInput('RACE-1')),
      insertBookingIfAvailable(db, newBookingInput('RACE-2')),
    ])
    expect(results.filter(Boolean)).toHaveLength(1)

    const rows = await db.select().from(bookings).all()
    expect(rows).toHaveLength(1)
  })

  it('enforces the per-email pending cap inside the atomic insert', async () => {
    const options = { maxActivePendingPerEmail: 2 }
    expect(await insertBookingIfAvailable(db, newBookingInput('CAP-1'), options)).not.toBeNull()
    expect(await insertBookingIfAvailable(db, newBookingInput('CAP-2', '2027-02-01', '2027-02-03'), options)).not.toBeNull()
    expect(await insertBookingIfAvailable(db, newBookingInput('CAP-3', '2027-03-01', '2027-03-03'), options)).toBeNull()
  })

  it('confirms only pending, unexpired bookings', async () => {
    const booking: Booking = await createBooking()
    const updated = await confirmBookingIfPending(db, booking.id)
    expect(updated?.status).toBe('confirmed')

    const expired = await createBooking({ paymentExpiresAt: '2020-01-01T00:00:00.000Z' })
    expect(await confirmBookingIfPending(db, expired.id)).toBeNull()
  })

  it('cancels only pending bookings', async () => {
    const booking = await createBooking()
    const updated = await cancelBookingIfPending(db, booking.id)
    expect(updated?.status).toBe('cancelled')

    const confirmed = await createBooking({ status: 'confirmed', paymentExpiresAt: null })
    expect(await cancelBookingIfPending(db, confirmed.id)).toBeNull()
  })
})

describe('seed migrations', () => {
  it('provides three default images for each seeded villa', async () => {
    const images = await db.select().from(villaImages).all()
    expect(images).toHaveLength(15)
    for (const villaId of [1, 2, 3, 4, 5]) {
      expect(images.filter(image => image.villaId === villaId)).toHaveLength(3)
    }
  })
})

describe('rate limiting table', () => {
  it('allows up to the limit, blocks the next request, and reports retry time', async () => {
    const bucket = `test:${Date.now()}:${sequence++}`
    expect((await consumeRateLimit(db, bucket, 2, 60_000)).allowed).toBe(true)
    expect((await consumeRateLimit(db, bucket, 2, 60_000)).allowed).toBe(true)
    const blocked = await consumeRateLimit(db, bucket, 2, 60_000)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0)
  })
})
