import type { BookingStatus } from '../utils/booking'

export interface VillaImageDto {
  id: number
  villaId: number
  url: string
  alt: string
  sortOrder: number
  createdAt: string
}

export interface PublicVilla {
  id: number
  slug: string
  name: string
  tagline: string
  description: string
  pricePerNight: number
  capacity: number
  bedrooms: number
  images: VillaImageDto[]
}

export interface BookedRange {
  checkIn: string
  checkOut: string
}

export interface PublicVillaDetail extends PublicVilla {
  bookedRanges: BookedRange[]
}

export interface AvailabilityResponse {
  available: boolean | null
  conflict: BookedRange | null
}

export interface VillaSummary {
  id: number
  slug: string
  name: string
  pricePerNight: number
}

/**
 * Public booking view. The booking code is a bearer secret, so contact
 * details are masked and internal notes / database ids are never exposed.
 */
export interface PublicBooking {
  code: string
  villaId: number
  guestName: string
  guestEmail: string
  guestPhone: string
  checkIn: string
  checkOut: string
  guests: number
  nights: number
  totalPrice: number
  status: BookingStatus
  createdAt: string
  paymentExpiresAt: string | null
  paidAt: string | null
  villa: VillaSummary
}

export interface AdminBooking {
  id: number
  code: string
  villaId: number
  villaName: string
  guestName: string
  guestEmail: string
  guestPhone: string
  checkIn: string
  checkOut: string
  guests: number
  nights: number
  totalPrice: number
  status: BookingStatus
  notes: string | null
  createdAt: string
  paidAt: string | null
}

export interface BookingSummary {
  total: number
  pending: number
  confirmed: number
  revenue: number
}

export interface AdminBookingsResponse {
  items: AdminBooking[]
  total: number
  page: number
  limit: number
  stats: BookingSummary
}

export interface AdminDashboardMonth {
  key: string
  label: string
  total: number
}

export interface AdminDashboardOccupancy {
  nights: number
  capacity: number
  percent: number
}

export interface AdminDashboardResponse {
  stats: BookingSummary
  months: AdminDashboardMonth[]
  occupancy: AdminDashboardOccupancy
  recent: AdminBooking[]
}

export interface AdminVilla {
  id: number
  slug: string
  name: string
  tagline: string
  description: string
  pricePerNight: number
  capacity: number
  bedrooms: number
  active: boolean
  images: VillaImageDto[]
}
