import { readBody } from 'h3'
import { z } from 'zod'
import { assertAdminPassword, createAdminSession } from '../../utils/auth'
import { enforceRateLimit } from '../../utils/rate-limit'
import { parseInput } from '../../utils/validation'

const loginInput = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(256),
})

export default defineEventHandler(async (event) => {
  // FIX(security): slow down credential stuffing / brute force on the login form.
  await enforceRateLimit(event, useDB(event), 'admin-login', 10, 10 * 60 * 1000)

  const { email, password } = parseInput(loginInput, await readBody(event))
  await assertAdminPassword(event, email, password)
  await createAdminSession(event)
  return { ok: true }
})
