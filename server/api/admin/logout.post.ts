import { assertSameOrigin, clearAdminSession } from '../../utils/auth'
import { logSecurityEvent } from '../../utils/audit'

export default defineEventHandler(async (event) => {
  // Logout stays reachable without a session (so an expired cookie can be
  // cleared), but it must still reject cross-site requests.
  assertSameOrigin(event)
  clearAdminSession(event)
  await logSecurityEvent(event, 'admin_logout')
  return { ok: true }
})
