import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { sha256Hex } from '../server/utils/crypto'

vi.stubGlobal('getRequestIP', () => '203.0.113.7')

describe('security audit log', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('hashes the client IP instead of logging it raw', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const { logSecurityEvent } = await import('../server/utils/audit')

    await logSecurityEvent({} as any, 'admin_login_failed', undefined, { reason: 'invalid_credentials' })

    expect(info).toHaveBeenCalledTimes(1)
    const entry = JSON.parse(String(info.mock.calls[0][0]))
    expect(entry).toMatchObject({
      type: 'SECURITY_AUDIT',
      action: 'admin_login_failed',
      userId: 'anonymous',
      metadata: { reason: 'invalid_credentials' },
    })
    expect(entry.ipHash).toBe(await sha256Hex('203.0.113.7'))
    expect(JSON.stringify(entry)).not.toContain('203.0.113.7')
  })
})

describe('parseBody', () => {
  beforeAll(() => {
    vi.stubGlobal('readValidatedBody', async (event: any, validate: any) => validate(event.body))
    vi.stubGlobal('createError', (input: any) => Object.assign(new Error(input.statusMessage), input))
  })

  it('normalises a valid login payload', async () => {
    const { loginSchema, parseBody } = await import('../server/utils/validator')
    const data = await parseBody(
      { body: { email: ' Admin@Example.com ', password: 'long-enough' } } as any,
      loginSchema,
    )
    expect(data).toEqual({ email: 'admin@example.com', password: 'long-enough' })
  })

  it('rejects an invalid payload with 400 and field errors', async () => {
    const { loginSchema, parseBody } = await import('../server/utils/validator')
    const error = await parseBody(
      { body: { email: 'nope', password: 'x' } } as any,
      loginSchema,
    ).then(() => null, (err: any) => err)

    expect(error?.statusCode).toBe(400)
    expect(error?.data).toMatchObject({ email: expect.any(Array), password: expect.any(Array) })
  })
})
