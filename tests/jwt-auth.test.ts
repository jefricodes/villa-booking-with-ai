import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { signAccessToken, verifyAccessToken } from '../server/utils/token'

/**
 * The admin session is now a signed JWT (HS256). These tests pin the security
 * properties that matter: the payload round-trips, and a token is rejected when
 * it is tampered with, signed by another secret, unsigned, or when the secret
 * has been rotated.
 */

const SECRET = 'test-session-secret-with-enough-entropy'
let config: Record<string, unknown> = {}

beforeAll(() => {
  vi.stubGlobal('useRuntimeConfig', () => config)
})

beforeEach(() => {
  config = { sessionSecret: SECRET }
})

describe('admin access token (JWT)', () => {
  it('round-trips the admin identity', async () => {
    const token = await signAccessToken({ userId: 'admin', role: 'admin' })
    expect(token.split('.')).toHaveLength(3)
    expect(await verifyAccessToken(token)).toEqual({ userId: 'admin', role: 'admin' })
  })

  it('rejects a token signed with another secret', async () => {
    const token = await signAccessToken({ userId: 'admin', role: 'admin' })
    config = { sessionSecret: 'another-session-secret-with-entropy' }
    expect(await verifyAccessToken(token)).toBeNull()
  })

  it('rejects a tampered payload', async () => {
    const token = await signAccessToken({ userId: 'admin', role: 'admin' })
    const [header, , signature] = token.split('.')
    const forged = Buffer.from(JSON.stringify({ userId: 'admin', role: 'superadmin' })).toString('base64url')
    expect(await verifyAccessToken(`${header}.${forged}.${signature}`)).toBeNull()
  })

  it('rejects an unsigned ("alg: none") token', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
    const payload = Buffer.from(JSON.stringify({ userId: 'admin', role: 'admin' })).toString('base64url')
    expect(await verifyAccessToken(`${header}.${payload}.`)).toBeNull()
  })

  it('rejects malformed tokens and missing payload fields', async () => {
    expect(await verifyAccessToken('')).toBeNull()
    expect(await verifyAccessToken('not-a-jwt')).toBeNull()

    const withoutRole = await signAccessToken({ userId: 'admin', role: '' })
    expect(await verifyAccessToken(withoutRole)).toBeNull()
  })

  it('fails closed when the secret is missing or too short', async () => {
    const token = await signAccessToken({ userId: 'admin', role: 'admin' })
    config = { sessionSecret: 'short' }
    expect(await verifyAccessToken(token)).toBeNull()
    expect(await signAccessToken({ userId: 'admin', role: 'admin' }).then(() => null, error => error))
      .toBeInstanceOf(Error)
  })

  it('invalidates every existing session when the secret is rotated', async () => {
    const oldToken = await signAccessToken({ userId: 'admin', role: 'admin' })
    config = { sessionSecret: `${SECRET}-rotated` }

    expect(await verifyAccessToken(oldToken)).toBeNull()
    const newToken = await signAccessToken({ userId: 'admin', role: 'admin' })
    expect(await verifyAccessToken(newToken)).toEqual({ userId: 'admin', role: 'admin' })
  })
})
