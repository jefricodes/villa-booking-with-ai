import type { H3Event } from 'h3'
import { requireAuth } from './authGuard'

export async function requireRole(event: H3Event, allowedRoles: string[]) {
  const user = await requireAuth(event)
  if (!allowedRoles.includes(user.role)) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden: Akses ditolak' })
  }
  return user
}

export function requireOwnership(currentUserId: string, resourceOwnerId: string, role?: string) {
  if (currentUserId !== resourceOwnerId && role !== 'admin') {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden: Bukan pemilik data' })
  }
}
