import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sha256Hex } from '../server/utils/crypto'
import { checkRateLimit, resetRateLimit } from '../server/utils/rateLimit'

/**
 * Fixed-window limiter used by the admin login endpoint: max 5 attempts per
 * minute per IP. Storage is stubbed with an in-memory Map; Nitro's real
 * `useStorage('cache')` is used in the app.
 */

const store = new Map<string, unknown>()
const storage = {
  getItem: async (key: string) => store.get(key) ?? null,
  setItem: async (key: string, value: unknown) => { store.set(key, value) },
  removeItem: async (key: string) => { store.delete(key) },
}

let ip = '203.0.113.7'

vi.stubGlobal('getRequestIP', () => ip)
vi.stubGlobal('useStorage', () => storage)
vi.stubGlobal('createError', (input: any) => Object.assign(new Error(input.statusMessage), input))

const event = {} as any
const KEY = 'admin-login'

async function attempt() {
  return checkRateLimit(event, KEY, 5, 60).then(() => null, (error: any) => error)
}

beforeEach(() => {
  store.clear()
  ip = '203.0.113.7'
})

describe('rate limit', () => {
  it('allows 5 attempts and rejects the 6th with 429', async () => {
    for (let i = 1; i <= 5; i++) {
      expect(await attempt()).toBeNull()
    }
    const error = await attempt()
    expect(error?.statusCode).toBe(429)
  })

  it('resets the counter after a successful login', async () => {
    for (let i = 1; i <= 5; i++) await attempt()
    expect((await attempt())?.statusCode).toBe(429)

    await resetRateLimit(event, KEY)
    expect(await attempt()).toBeNull()
  })

  it('keeps a separate counter per IP', async () => {
    for (let i = 1; i <= 5; i++) await attempt()
    expect((await attempt())?.statusCode).toBe(429)

    ip = '198.51.100.9'
    expect(await attempt()).toBeNull()
  })

  it('starts a new window once the old one expired', async () => {
    const key = `ratelimit:${KEY}:${await sha256Hex(ip)}`
    store.set(key, { count: 5, expiresAt: Date.now() - 1 })

    expect(await attempt()).toBeNull()
    expect(store.get(key)).toMatchObject({ count: 1 })
  })

  it('never stores the raw IP address', async () => {
    await attempt()
    expect([...store.keys()].join(' ')).not.toContain(ip)
    expect([...store.keys()][0]).toBe(`ratelimit:${KEY}:${await sha256Hex(ip)}`)
  })
})
