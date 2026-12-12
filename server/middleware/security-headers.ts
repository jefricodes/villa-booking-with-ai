import { getRequestURL, setHeader } from 'h3'

/**
 * Baseline security headers. Admin and booking routes get the strictest
 * treatment: they carry guest PII and must never be indexed, cached by
 * intermediaries, or leak their URL through the Referer header.
 */
export default defineEventHandler((event) => {
  const { pathname } = getRequestURL(event)
  const isAdmin = pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/api/admin')
  const isBooking = pathname.startsWith('/bookings/') || pathname.startsWith('/api/bookings')
  const sensitive = isAdmin || isBooking

  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  setHeader(event, 'Referrer-Policy', sensitive ? 'no-referrer' : 'strict-origin-when-cross-origin')

  if (!sensitive) return

  setHeader(event, 'X-Robots-Tag', 'noindex, nofollow, noarchive')
  setHeader(event, 'Cache-Control', 'no-store, private')

  if (isAdmin) {
    setHeader(event, 'X-Frame-Options', 'DENY')
    setHeader(event, 'Cross-Origin-Opener-Policy', 'same-origin')
    setHeader(event, 'Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  }
})
