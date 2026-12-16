import { sql } from 'drizzle-orm'
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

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
  createdAt: text('created_at').notNull().default(sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`),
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
  status: text('status').notNull().default('pending_payment'),
  notes: text('notes'),
  createdAt: text('created_at').notNull().default(sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`),
  paymentExpiresAt: text('payment_expires_at'),
  paidAt: text('paid_at'),
}, (t) => [
  index('bookings_villa_dates_idx').on(t.villaId, t.checkIn, t.checkOut),
  index('bookings_status_idx').on(t.status),
])

/**
 * Security state for the stateless admin session cookie. A single row (id = 1)
 * records the moment all sessions issued before it became invalid, which is
 * what makes "logout all devices" possible without storing every session.
 */
export const authState = sqliteTable('auth_state', {
  id: integer('id').primaryKey(),
  sessionsValidAfter: text('sessions_valid_after').notNull().default('1970-01-01T00:00:00.000Z'),
})

/**
 * Fixed-window counters for throttling login and booking creation. Stored in
 * D1 so every Worker isolate shares the same window.
 */
export const rateLimits = sqliteTable('rate_limits', {
  bucket: text('bucket').primaryKey(),
  windowStart: integer('window_start').notNull(),
  count: integer('count').notNull().default(0),
})

export type Villa = typeof villas.$inferSelect
export type VillaImage = typeof villaImages.$inferSelect
export type Booking = typeof bookings.$inferSelect
