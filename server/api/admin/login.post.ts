import { readBody } from 'h3'
import { z } from 'zod'
import { assertAdminPassword, createAdminSession } from '../../utils/auth'
import { parseInput } from '../../utils/validation'
import { enforceRateLimit } from '../../utils/rateLimit'

const loginInput = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
})

export default defineEventHandler(async (event) => {
  const { email, password } = parseInput(loginInput, await readBody(event))
  const db = useDB(event)
  await enforceRateLimit(event, db, 'admin-login', 10, 900)
  assertAdminPassword(event, email, password)
  await createAdminSession(event)
  return { ok: true }
})
