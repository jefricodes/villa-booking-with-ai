import { clearAdminSession, requireAdmin, revokeAllSessions } from '../../utils/auth'

/**
 * Revokes every admin session (all browsers/devices) by moving the
 * `sessions_valid_after` watermark forward, then clears the caller's cookie.
 */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const sessionsValidAfter = await revokeAllSessions(event)
  clearAdminSession(event)
  return { ok: true, sessionsValidAfter }
})
