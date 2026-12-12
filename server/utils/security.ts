/**
 * Small, dependency-free security helpers shared by admin auth and the public
 * booking endpoints. Kept pure so they are easy to unit test.
 */

/** True for `/api/admin` and everything below it. */
export function isAdminApiPath(pathname: string): boolean {
  return pathname === '/api/admin' || pathname.startsWith('/api/admin/')
}

/** True for the backoffice pages (`/admin`, `/admin/bookings`, ...). */
export function isAdminPagePath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/')
}

/** Endpoints that must stay reachable without a session. */
export function isPublicAdminApiPath(pathname: string): boolean {
  // login establishes the session; logout only clears the cookie.
  return pathname === '/api/admin/login' || pathname === '/api/admin/logout'
}

/** The login page itself must stay reachable while logged out. */
export function isPublicAdminPagePath(pathname: string): boolean {
  return pathname === '/admin/login'
}

/**
 * CSRF defence in depth for cookie-authenticated mutations: when a browser
 * sends `Origin` (or at least `Referer`), it must match the request host.
 * Requests without either header (curl, server-to-server) are allowed; they
 * cannot be forged by a browser on another site.
 */
export function isSameOrigin(
  requestUrl: string,
  origin?: string | null,
  referer?: string | null,
): boolean {
  const candidate = origin || referer
  if (!candidate) return true

  try {
    return new URL(candidate).host === new URL(requestUrl).host
  }
  catch {
    // Malformed header: treat as hostile.
    return false
  }
}
