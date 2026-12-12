import { readBody } from 'h3'
import { z } from 'zod'
import { assertAdminPassword, createAdminSession } from '../../utils/auth'
import { parseInput } from '../../utils/validation'

const loginInput = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
})

export default defineEventHandler(async (event) => {
  const { email, password } = parseInput(loginInput, await readBody(event))
  await assertAdminPassword(event, email, password)
  await createAdminSession(event)
  return { ok: true }
})
