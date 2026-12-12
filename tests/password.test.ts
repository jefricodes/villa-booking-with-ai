import { describe, expect, it } from 'vitest'
import { hashPassword, verifyPassword } from '../server/utils/password'

/**
 * Admin passwords are stored as PBKDF2 hashes (`saltHex:hashHex`), never as
 * plaintext. These tests cover the properties the login relies on.
 */

describe('admin password hashing', () => {
  it('verifies the correct password and rejects a wrong one', async () => {
    const stored = await hashPassword('a-strong-admin-password')
    expect(stored).toMatch(/^[0-9a-f]{32}:[0-9a-f]{64}$/)
    expect(await verifyPassword('a-strong-admin-password', stored)).toBe(true)
    expect(await verifyPassword('a-strong-admin-passworD', stored)).toBe(false)
    expect(await verifyPassword('', stored)).toBe(false)
  })

  it('uses a random salt, so the same password hashes differently', async () => {
    const first = await hashPassword('same-password-1234')
    const second = await hashPassword('same-password-1234')
    expect(first).not.toBe(second)
    expect(await verifyPassword('same-password-1234', first)).toBe(true)
    expect(await verifyPassword('same-password-1234', second)).toBe(true)
  })

  it('never stores the plaintext password', async () => {
    const stored = await hashPassword('do-not-store-me-1234')
    expect(stored).not.toContain('do-not-store-me-1234')
  })

  it('fails closed on a malformed stored hash', async () => {
    expect(await verifyPassword('anything', '')).toBe(false)
    expect(await verifyPassword('anything', 'not-a-hash')).toBe(false)
    expect(await verifyPassword('anything', 'aaaa:bbbb')).toBe(false)
  })
})
