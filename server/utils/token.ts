import { SignJWT, jwtVerify } from 'jose'

/**
 * Admin access tokens (JWT, HS256).
 *
 * The signing key is `NUXT_SESSION_SECRET`, the same secret the admin session
 * used before: rotating it must invalidate every existing browser session.
 * Keeping it in `sessionSecret` also means the login-throttle salt and the
 * token key rotate together.
 */

const encoder = new TextEncoder()

export interface AccessTokenPayload {
  userId: string
  role: string
  [key: string]: unknown
}

function getSecret(): Uint8Array {
  const secret = String(useRuntimeConfig().sessionSecret ?? '')
  if (secret.length < 32) {
    throw new Error('NUXT_SESSION_SECRET minimal 32 karakter untuk menandatangani sesi admin')
  }
  return encoder.encode(secret)
}

export async function signAccessToken(payload: AccessTokenPayload, expiresIn = '2h'): Promise<string> {
  return await new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getSecret())
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret(), { algorithms: ['HS256'] })
    if (typeof payload.userId !== 'string' || !payload.userId) return null
    if (typeof payload.role !== 'string' || !payload.role) return null
    return { userId: payload.userId, role: payload.role }
  }
  catch {
    return null
  }
}
