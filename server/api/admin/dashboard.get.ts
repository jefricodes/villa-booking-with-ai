import { and, desc, eq, gte, lt, sql } from 'drizzle-orm'
import { bookings, villas } from '../../database/schema'
import { requireAdmin } from '../../utils/auth'
import { expireStaleBookings } from '../../utils/bookings'
import { addDaysISO, todayISO, VILLA_TIME_ZONE } from '../../../shared/utils/dates'
import type {
  AdminBooking,
  AdminDashboardMonth,
  AdminDashboardResponse,
  BookingSummary,
} from '../../../shared/types/api'

const MONTH_COUNT = 6
const HORIZON_DAYS = 30
const RECENT_LIMIT = 6
const monthLabelFormatter = new Intl.DateTimeFormat('id-ID', { month: 'short', timeZone: 'UTC' })

export default defineEventHandler(async (event): Promise<AdminDashboardResponse> => {
  await requireAdmin(event)
  const db = useDB(event)
  await expireStaleBookings(db)

  const today = todayISO()
  const horizonEnd = addDaysISO(today, HORIZON_DAYS)
  const nowIso = new Date().toISOString()

  // Bucket by the villa's calendar month (Bali), not the server's UTC month.
  const nowParts = new Intl.DateTimeFormat('en-US', {
    timeZone: VILLA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date())
  const partNumber = (type: string) => Number(nowParts.find(part => part.type === type)?.value)
  const year = partNumber('year')
  const monthIndex = partNumber('month') - 1

  const months: AdminDashboardMonth[] = []
  for (let i = MONTH_COUNT - 1; i >= 0; i--) {
    const date = new Date(Date.UTC(year, monthIndex - i, 1))
    months.push({
      key: date.toISOString().slice(0, 7),
      label: monthLabelFormatter.format(date),
      total: 0,
    })
  }
  const firstMonth = months[0]
  const firstMonthStart = firstMonth ? `${firstMonth.key}-01` : `${today.slice(0, 7)}-01`
  const afterLastMonth = `${new Date(Date.UTC(year, monthIndex + 1, 1)).toISOString().slice(0, 7)}-01`

  const recentFields = {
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

  const [statsRow, monthRows, activeVillasRow, occupancyRow, recent] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)`,
        pending: sql<number>`coalesce(sum(CASE WHEN ${bookings.status} = 'pending_payment' THEN 1 ELSE 0 END), 0)`,
        confirmed: sql<number>`coalesce(sum(CASE WHEN ${bookings.status} = 'confirmed' THEN 1 ELSE 0 END), 0)`,
        revenue: sql<number>`coalesce(sum(CASE WHEN ${bookings.status} = 'confirmed' THEN ${bookings.totalPrice} ELSE 0 END), 0)`,
      })
      .from(bookings)
      .get(),
    db
      .select({
        month: sql<string>`substr(${bookings.checkIn}, 1, 7)`,
        total: sql<number>`coalesce(sum(${bookings.totalPrice}), 0)`,
      })
      .from(bookings)
      .where(and(
        eq(bookings.status, 'confirmed'),
        gte(bookings.checkIn, firstMonthStart),
        lt(bookings.checkIn, afterLastMonth),
      ))
      .groupBy(sql`substr(${bookings.checkIn}, 1, 7)`)
      .all(),
    db
      .select({ count: sql<number>`count(*)` })
      .from(villas)
      .where(eq(villas.active, true))
      .get(),
    db.get<{ nights: number }>(sql`
      SELECT COALESCE(SUM(
        CAST(
          julianday(MIN(${bookings.checkOut}, ${horizonEnd}))
          - julianday(MAX(${bookings.checkIn}, ${today}))
          AS INTEGER
        )
      ), 0) AS nights
      FROM bookings
      WHERE ${bookings.villaId} IN (SELECT id FROM villas WHERE active = 1)
        AND (
          ${bookings.status} = 'confirmed'
          OR (${bookings.status} = 'pending_payment' AND ${bookings.paymentExpiresAt} > ${nowIso})
        )
        AND ${bookings.checkIn} < ${horizonEnd}
        AND ${bookings.checkOut} > ${today}
    `),
    db
      .select(recentFields)
      .from(bookings)
      .innerJoin(villas, eq(bookings.villaId, villas.id))
      .orderBy(desc(bookings.id))
      .limit(RECENT_LIMIT)
      .all(),
  ])

  for (const row of monthRows) {
    const bucket = months.find(month => month.key === row.month)
    if (bucket) bucket.total += Number(row.total)
  }

  const stats: BookingSummary = {
    total: Number(statsRow?.total ?? 0),
    pending: Number(statsRow?.pending ?? 0),
    confirmed: Number(statsRow?.confirmed ?? 0),
    revenue: Number(statsRow?.revenue ?? 0),
  }
  const capacity = Number(activeVillasRow?.count ?? 0) * HORIZON_DAYS
  const nights = Number(occupancyRow?.nights ?? 0)

  return {
    stats,
    months,
    occupancy: {
      nights,
      capacity,
      percent: capacity > 0 ? Math.min(100, Math.round((nights / capacity) * 100)) : 0,
    },
    recent: recent as AdminBooking[],
  }
})
