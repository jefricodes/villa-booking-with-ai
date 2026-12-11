import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import * as schema from '../server/database/schema'
import { bookings } from '../server/database/schema'
import { expireStaleBookings, findConflictingBooking } from '../server/utils/bookings'
import type { AppDB } from '../server/utils/db'

/**
 * Runs the real migration SQL against an isolated local D1 database, then
 * exercises the overlap/expiry queries that protect against double booking.
 */
let proxy: any
let db: AppDB
let persistDir: string
let sequence = 0

const STAY = { checkIn: '2027-01-10', checkOut: '2027-01-12' }

/** Minimal splitter for our migration files (line comments + `;` terminators). */
function splitStatements(sql: string): string[] {
  return sql
    .replace(/^\s*--.*$/gm, '')
    .split(/;\s*(?:\n|$)/)
    .map(statement => statement.trim())
    .filter(Boolean)
}

beforeAll(async () => {
  persistDir = mkdtempSync(join(tmpdir(), 'villa-d1-'))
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
