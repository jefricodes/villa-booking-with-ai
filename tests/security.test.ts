import { describe, expect, it } from 'vitest'
import {
  isAdminApiPath,
  isAdminPagePath,
  isPublicAdminApiPath,
  isPublicAdminPagePath,
  isSameOrigin,
} from '../server/utils/security'
import { maskEmail, maskPhone, publicBookingView } from '../server/utils/privacy'

describe('same-origin check', () => {
  const url = 'https://villa.example/api/admin/login'

  it('allows a matching origin', () => {
    expect(isSameOrigin(url, 'https://villa.example')).toBe(true)
  })

  it('rejects a foreign origin', () => {
    expect(isSameOrigin(url, 'https://evil.example')).toBe(false)
  })

  it('falls back to the referer', () => {
    expect(isSameOrigin(url, null, 'https://villa.example/admin')).toBe(true)
    expect(isSameOrigin(url, null, 'https://evil.example/page')).toBe(false)
  })

  it('allows non-browser requests without origin or referer', () => {
    expect(isSameOrigin(url)).toBe(true)
  })

  it('rejects malformed headers', () => {
    expect(isSameOrigin(url, 'not-a-url')).toBe(false)
  })
})

describe('admin route classification', () => {
  it('matches admin API paths', () => {
    expect(isAdminApiPath('/api/admin')).toBe(true)
    expect(isAdminApiPath('/api/admin/bookings')).toBe(true)
    expect(isAdminApiPath('/api/adminx')).toBe(false)
    expect(isAdminApiPath('/api/bookings')).toBe(false)
  })

  it('matches admin page paths', () => {
    expect(isAdminPagePath('/admin')).toBe(true)
    expect(isAdminPagePath('/admin/bookings')).toBe(true)
    expect(isAdminPagePath('/administrator')).toBe(false)
  })

  it('only leaves login/logout public', () => {
    expect(isPublicAdminApiPath('/api/admin/login')).toBe(true)
    expect(isPublicAdminApiPath('/api/admin/logout')).toBe(true)
    expect(isPublicAdminApiPath('/api/admin/bookings')).toBe(false)
    expect(isPublicAdminPagePath('/admin/login')).toBe(true)
    expect(isPublicAdminPagePath('/admin/bookings')).toBe(false)
  })
})

describe('PII minimisation', () => {
  it('masks the local part of an email', () => {
    expect(maskEmail('budi@example.com')).toBe('b***@example.com')
    expect(maskEmail('a@example.com')).toBe('a***@example.com')
    expect(maskEmail('not-an-email')).toBe('***')
  })

  it('masks the middle of a phone number', () => {
    expect(maskPhone('081234567890')).toBe('0812*****890')
    expect(maskPhone('123')).toBe('***')
  })

  it('exposes only masked contact data and no notes', () => {
    const view = publicBookingView({
      id: 1,
      code: 'VB-ABC123',
      villaId: 1,
      guestName: 'Budi',
      guestEmail: 'budi@example.com',
      guestPhone: '081234567890',
      checkIn: '2027-01-10',
      checkOut: '2027-01-12',
      guests: 1,
      nights: 2,
      totalPrice: 1_700_000,
      status: 'confirmed',
      createdAt: '2026-12-12T00:00:00.000Z',
      notes: 'Jemput saya di Jalan Rahasia 5',
    })

    expect(view.guestEmail).toBe('b***@example.com')
    expect(view.guestPhone).toBe('0812*****890')
    expect(view).not.toHaveProperty('notes')
    expect(JSON.stringify(view)).not.toContain('budi@example.com')
    expect(JSON.stringify(view)).not.toContain('081234567890')
    expect(JSON.stringify(view)).not.toContain('Jalan Rahasia')
  })

  it('drops any column that is not on the allowlist', () => {
    const view = publicBookingView({
      id: 1,
      code: 'VB-ABC123',
      villaId: 1,
      guestName: 'Budi',
      guestEmail: 'budi@example.com',
      guestPhone: '081234567890',
      checkIn: '2027-01-10',
      checkOut: '2027-01-12',
      guests: 2,
      nights: 2,
      totalPrice: 1_700_000,
      status: 'confirmed',
      createdAt: '2026-12-12T00:00:00.000Z',
      paymentExpiresAt: null,
      paidAt: null,
      notes: 'rahasia',
      // Fields a future migration might add; they must not leak.
      guestIdNumber: '3171xxxxxxxxxxxx',
      internalFlag: true,
      adminComment: 'jangan tampilkan',
    } as any)

    expect(Object.keys(view).sort()).toEqual([
      'checkIn',
      'checkOut',
      'code',
      'createdAt',
      'guestEmail',
      'guestName',
      'guestPhone',
      'guests',
      'id',
      'nights',
      'paidAt',
      'paymentExpiresAt',
      'status',
      'totalPrice',
      'villaId',
    ])
    expect(JSON.stringify(view)).not.toContain('3171')
    expect(JSON.stringify(view)).not.toContain('jangan tampilkan')
  })
})
