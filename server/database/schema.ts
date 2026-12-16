import { sql } from 'drizzle-orm'
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { BOOKING_STATUSES } from '../../shared/utils/booking'

export const villas = sqliteTable('villas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  tagline: text('tagline').notNull(),
  description: text('description').notNull(),
  pricePerNight: integer('price_per_night').notNull(),
  capacity: integer('capacity').notNull().default(2),
  bedrooms: integer('bedrooms').notNull().default(1),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
})

export const villaImages = sqliteTable('villa_images', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  villaId: integer('villa_id').notNull().references(() => villas.id, { onDelete: 'cascade' }),
  url: text('url').notNull(),
  alt: text('alt').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
}, (t) => [
  index('villa_images_villa_idx').on(t.villaId, t.sortOrder),
])

export const bookings = sqliteTable('bookings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  code: text('code').notNull().unique(),
  villaId: integer('villa_id').notNull().references(() => villas.id),
  guestName: text('guest_name').notNull(),
  guestEmail: text('guest_email').notNull(),
  guestPhone: text('guest_phone').notNull(),
  checkIn: text('check_in').notNull(),
  checkOut: text('check_out').notNull(),
  guests: integer('guests').notNull().default(1),
  nights: integer('nights').notNull(),
  totalPrice: integer('total_price').notNull(),
  status: text('status', { enum: BOOKING_STATUSES }).notNull().default('pending_payment'),
  notes: text('notes'),
  createdAt: text('created_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  paymentExpiresAt: text('payment_expires_at'),
  paidAt: text('paid_at'),
}, (t) => [
  index('bookings_villa_dates_idx').on(t.villaId, t.checkIn, t.checkOut),
  index('bookings_status_idx').on(t.status),
])

export const rateLimits = sqliteTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  resetAt: text('reset_at').notNull(),
}, (t) => [
  index('rate_limits_reset_idx').on(t.resetAt),
])

export type Villa = typeof villas.$inferSelect
export type VillaImage = typeof villaImages.$inferSelect
export type Booking = typeof bookings.$inferSelect
