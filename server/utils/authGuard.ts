import type { H3Event } from 'h3'
import { AUTH_COOKIE } from './cookie'
import { verifyAccessToken } from './token'

export async function requireAuth(event: H3Event) {
  const token = getCookie(event, AUTH_COOKIE)
  if (!token) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized: Token tidak ditemukan' })
  }

  const user = await verifyAccessToken(token)
  if (!user) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized: Sesi tidak valid' })
  }

  event.context.user = user
  return user
}
