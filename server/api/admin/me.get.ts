import { requireAdmin } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  const session = await requireAdmin(event)
  return { admin: true, role: session.role }
})
