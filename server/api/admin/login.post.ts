import { assertAdminPassword, assertSameOrigin, createAdminSession, getAdminConfig } from '../../utils/auth'
import { logSecurityEvent } from '../../utils/audit'
import { assertLoginAllowed, clearLoginFailures, loginThrottleKey, recordLoginFailure } from '../../utils/login-throttle'
import { checkRateLimit, resetRateLimit } from '../../utils/rateLimit'
import { loginSchema, parseBody } from '../../utils/validator'

const RATE_LIMIT_KEY = 'admin-login'
const RATE_LIMIT_MAX = 5
const RATE_LIMIT_WINDOW_SECONDS = 60

export default defineEventHandler(async (event) => {
  assertSameOrigin(event)

  const { email, password } = await parseBody(event, loginSchema)
  const db = useDB(event)
  const { sessionSecret } = getAdminConfig(event)
  const throttleKey = await loginThrottleKey(event, sessionSecret)

  // Short window (1 minute, in-memory/KV): stop rapid retries right away.
  try {
    await checkRateLimit(event, RATE_LIMIT_KEY, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_SECONDS)
  }
  catch (error) {
    await logSecurityEvent(event, 'admin_login_rate_limited')
    throw error
  }
  // Durable window (15 minutes, D1): survives isolate restarts.
  await assertLoginAllowed(db, throttleKey)

  try {
    await assertAdminPassword(event, email, password)
  }
  catch (error) {
    await recordLoginFailure(db, throttleKey)
    await logSecurityEvent(event, 'admin_login_failed', undefined, { reason: 'invalid_credentials' })
    throw error
  }

  await clearLoginFailures(db, throttleKey)
  await resetRateLimit(event, RATE_LIMIT_KEY)
  await createAdminSession(event)
  await logSecurityEvent(event, 'admin_login_success', 'admin')
  return { ok: true }
})
