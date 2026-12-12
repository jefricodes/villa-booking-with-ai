import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '../server/database/schema'
import { bookings } from '../server/database/schema'
import type { AppDB } from '../server/utils/db'
import { applyMigrations } from './helpers/migrations'

/**
 * Lifecycle tests for the cancellation / expiry rules, driven through the real
 * request handlers (not the query helpers):
 *
 *  - a cancelled or expired booking must release its dates;
 *  - a stale request (retry, cached payment page) must NOT be able to flip a
 *    cancelled/expired booking back to confirmed;
 *  - a booking that is still inside its payment window must keep holding its
 *    dates.
 *
 * Nitro auto-imports are stubbed and `readBody`/`getRouterParam` are replaced
 * with tiny versions that read a plain event object, so the handlers can run
 * outside a Worker.
 */
vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<typeof import('h3')>()
  return {
    ...actual,
    readBody: async (event: any) => event.body,
    getRouterParam: (event: any, name: string) => event.context?.params?.[name],
    setResponseStatus: (event: any, status: number) => {
      event.status = status
    },
  }
})

const STAY = { checkIn: '2027-06-10', checkOut: '2027-06-13' }
const PAST_DEADLINE = '2020-01-01T00:00:00.000Z'

let proxy: any
let db: AppDB
let persistDir: string

let createBooking: (event: any) => Promise<any>
let payBooking: (event: any) => Promise<any>
let cancelBooking: (event: any) => Promise<any>
let getVilla: (event: any) => Promise<any>

function eventFor(params: Record<string, string> = {}, body?: unknown) {
  return { context: { params }, body, status: undefined as number | undefined }
}

function payload(guest: string, stay = STAY) {
  return {
    villaId: 1,
    guestName: `Tamu ${guest}`,
    guestEmail: `lifecycle-${guest}@example.com`,
    guestPhone: '081234567890',
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    guests: 2,
  }
}

/** Create a booking through the real POST handler and return its code. */
async function book(guest: string, stay = STAY): Promise<{ code: string, status?: number }> {
  const event = eventFor({}, payload(guest, stay))
  const body = await createBooking(event)
  return { code: body.code, status: event.status }
}

async function captureRejection(promise: Promise<unknown>): Promise<any> {
  const error = await promise.then(() => null, (err: unknown) => err)
  expect(error).toBeTruthy()
  return error
}

async function statusOf(code: string) {
  const row = await db.select().from(bookings).where(eq(bookings.code, code)).get()
  return row?.status
}

async function rowsForStay() {
  return db.select().from(bookings).where(eq(bookings.villaId, 1)).all()
}

async function bookedRanges() {
  const villa = await getVilla(eventFor({ id: '1' }))
  return villa.bookedRanges as Array<{ checkIn: string, checkOut: string }>
}

beforeAll(async () => {
  persistDir = mkdtempSync(join(tmpdir(), 'villa-lifecycle-'))
  const { getPlatformProxy } = await import('wrangler') as any
  proxy = await getPlatformProxy({
    configPath: resolve(process.cwd(), 'wrangler.jsonc'),
    persist: { path: persistDir },
  })

  const d1 = proxy.env.DB
  await applyMigrations(d1)
  db = drizzle(d1, { schema }) as unknown as AppDB

  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('useDB', () => db)
  vi.stubGlobal('useRuntimeConfig', () => ({}))

  createBooking = (await import('../server/api/bookings/index.post')).default as any
  payBooking = (await import('../server/api/bookings/[code]/pay.post')).default as any
  cancelBooking = (await import('../server/api/bookings/[code]/cancel.post')).default as any
  getVilla = (await import('../server/api/villas/[id].get')).default as any
})

afterAll(async () => {
  vi.unstubAllGlobals()
  await proxy?.dispose()
  if (persistDir) rmSync(persistDir, { recursive: true, force: true })
})

beforeEach(async () => {
  await db.delete(bookings)
})

describe('cancelled booking', () => {
  it('releases its dates so another guest can book them', async () => {
    const first = await book('A')
    expect(first.status).toBe(201)
    expect(await bookedRanges()).toEqual([{ checkIn: STAY.checkIn, checkOut: STAY.checkOut }])

    const cancelled = await cancelBooking(eventFor({ code: first.code }))
    expect(cancelled.status).toBe('cancelled')
    expect(await bookedRanges()).toEqual([])

    const second = await book('B')
    expect(second.status).toBe(201)
    expect(second.code).not.toBe(first.code)

    // Two rows exist (the cancelled one and the new one), not a double booking.
    const rows = await rowsForStay()
    expect(rows).toHaveLength(2)
    expect(rows.map(row => row.status).sort()).toEqual(['cancelled', 'pending_payment'])
    expect(await bookedRanges()).toEqual([{ checkIn: STAY.checkIn, checkOut: STAY.checkOut }])
  })

  it('refuses a stale payment retry instead of resurrecting it', async () => {
    const first = await book('A')
    await cancelBooking(eventFor({ code: first.code }))
    const second = await book('B')

    // Cached payment page / retry: POST /api/bookings/:code/pay
    const error = await captureRejection(payBooking(eventFor({ code: first.code })))
    expect(error.statusCode).toBe(400)
    expect(String(error.statusMessage)).toMatch(/dibatalkan/i)

    // Nothing changed: the cancelled booking stays cancelled and the guest who
    // rebooked the dates keeps their reservation.
    expect(await statusOf(first.code)).toBe('cancelled')
    expect(await statusOf(second.code)).toBe('pending_payment')
  })

  it('cannot be cancelled twice', async () => {
    const first = await book('A')
    await cancelBooking(eventFor({ code: first.code }))

    const error = await captureRejection(cancelBooking(eventFor({ code: first.code })))
    expect(error.statusCode).toBe(400)
    expect(String(error.statusMessage)).toMatch(/belum dibayar/i)
  })

  it('cannot be re-confirmed by a stale request once the dates are resold', async () => {
    const first = await book('A')
    await cancelBooking(eventFor({ code: first.code }))
    await book('B')

    // Even a direct status write is refused by the database trigger, so a
    // stale admin/cached request cannot create a double booking.
    const error = await db
      .update(bookings)
      .set({ status: 'confirmed' })
      .where(eq(bookings.code, first.code))
      .then(() => null, (err: unknown) => err)
    expect(String((error as any)?.cause ?? error)).toMatch(/booking_overlap/)

    expect(await statusOf(first.code)).toBe('cancelled')
  })
})

describe('expired booking', () => {
  it('releases its dates once the 15-minute window has passed', async () => {
    const first = await book('A')

    // Simulate the clock: the deadline is now in the past but nothing has run
    // expireStaleBookings() yet (D1 has no scheduler).
    await db
      .update(bookings)
      .set({ paymentExpiresAt: PAST_DEADLINE })
      .where(eq(bookings.code, first.code))
    expect(await statusOf(first.code)).toBe('pending_payment')

    const second = await book('B')
    expect(second.status).toBe(201)

    // The stale row is ignored both by the pre-check and by the DB trigger.
    const rows = await rowsForStay()
    expect(rows).toHaveLength(2)
    expect(await bookedRanges()).toEqual([{ checkIn: STAY.checkIn, checkOut: STAY.checkOut }])
  })

  it('refuses payment (410) and marks the booking expired', async () => {
    const first = await book('A')
    await db
      .update(bookings)
      .set({ paymentExpiresAt: PAST_DEADLINE })
      .where(eq(bookings.code, first.code))
    await book('B')

    const error = await captureRejection(payBooking(eventFor({ code: first.code })))
    expect(error.statusCode).toBe(410)
    expect(String(error.statusMessage)).toMatch(/15 menit|kedaluwarsa|habis/i)

    expect(await statusOf(first.code)).toBe('expired')
  })
})

describe('active payment window still holds the dates', () => {
  it('rejects a second booking while the first is pending', async () => {
    const first = await book('A')
    expect(first.status).toBe(201)

    const error = await captureRejection(book('B'))
    expect(error.statusCode).toBe(409)

    expect(await rowsForStay()).toHaveLength(1)
  })

  it('keeps the booking and confirms it when paid inside the window', async () => {
    const first = await book('A')
    const paid = await payBooking(eventFor({ code: first.code }))
    expect(paid.status).toBe('confirmed')
    expect(await statusOf(first.code)).toBe('confirmed')

    // Confirmed stays keep holding the dates, so the next guest is rejected.
    const error = await captureRejection(book('B'))
    expect(error.statusCode).toBe(409)
  })
})

describe('stale payment racing a cancellation', () => {
  // Pay and cancel both re-check the status and then write conditionally
  // (`WHERE id = ? AND status = 'pending_payment'`). Whichever request arrives
  // first wins the row; the other must observe the new state instead of
  // overwriting it. This is the "cached payment page + cancel" race.
  const stays = [
    { checkIn: '2027-08-01', checkOut: '2027-08-03' },
    { checkIn: '2027-08-05', checkOut: '2027-08-07' },
    { checkIn: '2027-08-10', checkOut: '2027-08-12' },
    { checkIn: '2027-08-15', checkOut: '2027-08-17' },
    { checkIn: '2027-08-20', checkOut: '2027-08-22' },
  ]

  it('settles on exactly one state and the loser is rejected', async () => {
    for (const [index, stay] of stays.entries()) {
      const booking = await book(`R${index}`, stay)
      expect(booking.status).toBe(201)

      // Both requests start from a `pending_payment` row at the same moment.
      const [pay, cancel] = await Promise.allSettled([
        payBooking(eventFor({ code: booking.code })),
        cancelBooking(eventFor({ code: booking.code })),
      ])

      const fulfilled = [pay, cancel].filter(result => result.status === 'fulfilled')
      expect(fulfilled).toHaveLength(1)

      const finalStatus = await statusOf(booking.code)
      if (pay.status === 'fulfilled') {
        // Payment won: cancel must see "already paid" and leave the row alone.
        expect(finalStatus).toBe('confirmed')
        expect(cancel.status).toBe('rejected')
        expect((cancel as PromiseRejectedResult).reason.statusCode).toBe(409)
      }
      else {
        // Cancellation won: the stale payment retry must not resurrect it.
        expect(finalStatus).toBe('cancelled')
        expect(pay.status).toBe('rejected')
        expect((pay as PromiseRejectedResult).reason.statusCode).toBe(400)

        const range = { checkIn: stay.checkIn, checkOut: stay.checkOut }
        expect(await bookedRanges()).not.toContainEqual(range)
      }
    }
  })

  it('never writes a confirmed row on top of a cancellation', async () => {
    const booking = await book('X')
    await cancelBooking(eventFor({ code: booking.code }))

    // Even many stale retries in parallel cannot flip the cancelled row back.
    const retries = await Promise.allSettled(
      Array.from({ length: 5 }, () => payBooking(eventFor({ code: booking.code }))),
    )
    expect(retries.every(result => result.status === 'rejected')).toBe(true)
    expect(await statusOf(booking.code)).toBe('cancelled')

    // And the dates stay released for the next guest.
    const next = await book('Y')
    expect(next.status).toBe(201)
  })
})
