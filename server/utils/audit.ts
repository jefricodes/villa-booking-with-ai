import type { H3Event } from 'h3'
import { sha256Hex } from './crypto'

/**
 * Structured security log. The client IP is hashed before it is written:
 * the log is useful for correlating attempts, but must not store raw PII.
 */
export async function logSecurityEvent(
  event: H3Event,
  action: string,
  userId?: string,
  metadata?: Record<string, unknown>,
) {
  try {
    const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
    console.info(JSON.stringify({
      timestamp: new Date().toISOString(),
      type: 'SECURITY_AUDIT',
      action,
      userId: userId || 'anonymous',
      ipHash: await sha256Hex(ip),
      metadata,
    }))
  }
  catch {
    // Audit logging must never break authentication.
  }
}

export function buildAnonymizedUserPayload(userId: string) {
  return {
    name: 'Deleted User',
    email: `deleted_${userId}@anonymized.local`,
    phone: null,
    passwordHash: 'REVOKED',
    deletedAt: new Date().toISOString(),
  }
}
