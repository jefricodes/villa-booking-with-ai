import { desc, eq } from 'drizzle-orm'
import { getQuery } from 'h3'
import { bookings, villas } from '../../../database/schema'
import { requireAdmin } from '../../../utils/auth'
import { BOOKING_STATUSES, expireStaleBookings } from '../../../utils/bookings'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const db = useDB(event)
  await expireStaleBookings(db)
  const status = getQuery(event).status

  const query = db
    .select({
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
    })
    .from(bookings)
    .innerJoin(villas, eq(bookings.villaId, villas.id))
    .orderBy(desc(bookings.id))

  if (typeof status === 'string' && BOOKING_STATUSES.includes(status as any)) {
    return query.where(eq(bookings.status, status)).all()
  }
  return query.all()
})
