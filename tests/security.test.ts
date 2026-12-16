import { describe, expect, it } from 'vitest'
import { toPublicBooking } from '../server/utils/publicBooking'
import { isBookingStatus } from '../shared/utils/booking'
import type { Booking, Villa } from '../server/database/schema'

const booking: Booking = {
  id: 42,
  code: 'VB-ABCDEFGHJK',
  villaId: 1,
  guestName: 'Tamu Rahasia',
  guestEmail: 'tamu@example.com',
  guestPhone: '081234567890',
  checkIn: '2027-01-10',
  checkOut: '2027-01-12',
  guests: 2,
  nights: 2,
  totalPrice: 1_700_000,
  status: 'pending_payment',
  notes: 'Catatan pribadi tamu',
  createdAt: '2026-12-16T01:02:03.456Z',
  paymentExpiresAt: '2026-12-16T01:17:03.456Z',
  paidAt: null,
}

const villa: Villa = {
  id: 1,
  slug: 'kamboja',
  name: 'Villa Kamboja',
  tagline: 'Hideaway tropis untuk berdua',
  description: 'Deskripsi',
  pricePerNight: 850_000,
  capacity: 2,
  bedrooms: 1,
  active: true,
}

describe('public booking DTO', () => {
  it('masks contact details and omits notes and internal ids', () => {
    const view = toPublicBooking(booking, villa)
    expect(view.guestEmail).toBe('ta***@example.com')
    expect(view.guestPhone).toBe('•••• 7890')
    expect(view.guestName).toBe('Tamu Rahasia')
    expect('notes' in view).toBe(false)
    expect('id' in view).toBe(false)
    expect(view.villa).toEqual({
      id: 1,
      slug: 'kamboja',
      name: 'Villa Kamboja',
      pricePerNight: 850_000,
    })
  })
})

describe('booking status guard', () => {
  it('accepts only known statuses', () => {
    expect(isBookingStatus('confirmed')).toBe(true)
    expect(isBookingStatus('expired')).toBe(true)
    expect(isBookingStatus('paid')).toBe(false)
    expect(isBookingStatus(undefined)).toBe(false)
  })
})
