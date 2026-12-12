import { getRequestURL, sendRedirect } from 'h3'
import { clearInvalidAdminSession, hasValidAdminSession, requireAdmin } from '../utils/auth'
import {
  isAdminApiPath,
  isAdminPagePath,
  isPublicAdminApiPath,
  isPublicAdminPagePath,
} from '../utils/security'

/**
 * Server-side gate for the whole backoffice.
 *
 * - `/api/admin/**` → 401 when the session is missing/invalid (403 for a
 *   cross-site mutation), except login/logout.
 * - `/admin/**` pages → redirect to the login page when the session is
 *   missing/invalid, so a full page load never renders admin HTML.
 *
 * This is intentionally route-based (deny by default): a future admin
 * endpoint is protected even if its handler forgets `requireAdmin`.
 */
export default defineEventHandler(async (event) => {
  const url = getRequestURL(event)
  const { pathname } = url

  if (isAdminApiPath(pathname)) {
    if (isPublicAdminApiPath(pathname)) return
    await requireAdmin(event)
    return
  }

  if (!isAdminPagePath(pathname) || isPublicAdminPagePath(pathname)) return

  if (!(await hasValidAdminSession(event))) {
    clearInvalidAdminSession(event)
    const target = `${pathname}${url.search}`
    return sendRedirect(event, `/admin/login?redirect=${encodeURIComponent(target)}`, 302)
  }
})
