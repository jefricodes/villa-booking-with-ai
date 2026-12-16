import { and, desc, eq, like, or, sql } from 'drizzle-orm'
import { getQuery } from 'h3'
import { bookings, villas } from '../../../database/schema'
import { requireAdmin } from '../../../utils/auth'
import { expireStaleBookings } from '../../../utils/bookings'
import { isBookingStatus } from '../../../../shared/utils/booking'
import type { AdminBooking, AdminBookingsResponse, BookingSummary } from '../../../../shared/types/api'

const DEFAULT_LIMIT = 25
const MAX_LIMIT = 100
const MAX_PAGE = 1_000_000
const MAX_SEARCH_LENGTH = 100

function positiveInt(value: unknown, fallback: number, max: number): number {
  const parsed = typeof value === 'string' ? Number.parseInt(value, 10) : Number.NaN
  if (!Number.isFinite(parsed) || parsed < 1) return fallback
  return Math.min(parsed, max)
}

export default defineEventHandler(async (event): Promise<AdminBookingsResponse> => {
  await requireAdmin(event)
  const db = useDB(event)
  await expireStaleBookings(db)

  const query = getQuery(event)
  const page = positiveInt(query.page, 1, MAX_PAGE)
  const limit = positiveInt(query.limit, DEFAULT_LIMIT, MAX_LIMIT)
  const status = query.status
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, MAX_SEARCH_LENGTH) : ''

  const conditions = []
  if (isBookingStatus(status)) conditions.push(eq(bookings.status, status))
  if (search) {
    const pattern = `%${search}%`
    conditions.push(or(
      like(bookings.code, pattern),
      like(bookings.guestName, pattern),
      like(bookings.guestEmail, pattern),
      like(villas.name, pattern),
    )!)
  }
  const whereClause = conditions.length ? and(...conditions) : undefined

  const selectFields = {
    id: bookings.id,
    code: bookings.code,
    villaId: bookings.villaId,
    villaName: villas.name,
    guestName: bookings.guestName,
    guestEmail: bookings.guestEmail,
    guestPhone: bookings.guestPhone,
    checkIn: bookings.checkIn,
    checkOut: bookings.checkOut,
    guests: bookings.guests,
    nights: bookings.nights,
    totalPrice: bookings.totalPrice,
    status: bookings.status,
    notes: bookings.notes,
    createdAt: bookings.createdAt,
    paidAt: bookings.paidAt,
  }

  const [items, totalRow, statsRow] = await Promise.all([
    db
      .select(selectFields)
      .from(bookings)
      .innerJoin(villas, eq(bookings.villaId, villas.id))
      .where(whereClause)
      .orderBy(desc(bookings.id))
      .limit(limit)
      .offset((page - 1) * limit)
      .all(),
    db
      .select({ count: sql<number>`count(*)` })
      .from(bookings)
      .innerJoin(villas, eq(bookings.villaId, villas.id))
      .where(whereClause)
      .get(),
    db
      .select({
        total: sql<number>`count(*)`,
        pending: sql<number>`coalesce(sum(CASE WHEN ${bookings.status} = 'pending_payment' THEN 1 ELSE 0 END), 0)`,
        confirmed: sql<number>`coalesce(sum(CASE WHEN ${bookings.status} = 'confirmed' THEN 1 ELSE 0 END), 0)`,
        revenue: sql<number>`coalesce(sum(CASE WHEN ${bookings.status} = 'confirmed' THEN ${bookings.totalPrice} ELSE 0 END), 0)`,
      })
      .from(bookings)
      .innerJoin(villas, eq(bookings.villaId, villas.id))
      .where(whereClause)
      .get(),
  ])

  const stats: BookingSummary = {
    total: Number(statsRow?.total ?? 0),
    pending: Number(statsRow?.pending ?? 0),
    confirmed: Number(statsRow?.confirmed ?? 0),
    revenue: Number(statsRow?.revenue ?? 0),
  }

  return {
    items: items as AdminBooking[],
    total: Number(totalRow?.count ?? 0),
    page,
    limit,
    stats,
  }
})
