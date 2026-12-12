import { getMethod, getRequestURL } from 'h3'
import { requireAdmin } from '../utils/auth'

/**
 * Protects every /api/admin/* endpoint by default (defense in depth: handlers
 * also call requireAdmin). Login and logout stay public so an expired session
 * can still sign in again or clear its cookie.
 */
const PUBLIC_ADMIN_PATHS = new Set(['/api/admin/login', '/api/admin/logout'])

export default defineEventHandler(async (event) => {
  if (getMethod(event) === 'OPTIONS') return
  const path = getRequestURL(event).pathname.replace(/\/+$/, '') || '/'
  if (path !== '/api/admin' && !path.startsWith('/api/admin/')) return
  if (PUBLIC_ADMIN_PATHS.has(path)) return
  await requireAdmin(event)
})
