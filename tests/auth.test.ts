import { describe, expect, it } from 'vitest'
import {
  DEV_ADMIN_EMAIL,
  DEV_ADMIN_PASSWORD,
  DEV_SESSION_SECRET,
  resolveAdminConfig,
  signAdminToken,
  verifyAdminToken,
} from '../server/utils/auth'

const PROD_CONFIG = {
  adminEmail: 'owner@villasenja.id',
  adminPassword: 'a-long-strong-password',
  sessionSecret: 's'.repeat(64),
}

describe('admin config resolution', () => {
  it('uses documented development defaults only in dev', () => {
    const config = resolveAdminConfig({}, true)
    expect(config).toEqual({
      email: DEV_ADMIN_EMAIL,
      password: DEV_ADMIN_PASSWORD,
      sessionSecret: DEV_SESSION_SECRET,
    })
  })

  it('fails closed in production when config is missing', () => {
    expect(() => resolveAdminConfig({}, false)).toThrow(/belum dikonfigurasi/i)
  })

  it('rejects development defaults and short secrets in production', () => {
    expect(() => resolveAdminConfig({ ...PROD_CONFIG, adminPassword: DEV_ADMIN_PASSWORD }, false))
      .toThrow(/password development/i)
    expect(() => resolveAdminConfig({ ...PROD_CONFIG, sessionSecret: DEV_SESSION_SECRET }, false))
      .toThrow(/NUXT_SESSION_SECRET/)
    expect(() => resolveAdminConfig({ ...PROD_CONFIG, sessionSecret: 'too-short' }, false))
      .toThrow(/NUXT_SESSION_SECRET/)
  })

  it('accepts strong production config', () => {
    expect(resolveAdminConfig(PROD_CONFIG, false)).toEqual({
      email: PROD_CONFIG.adminEmail,
      password: PROD_CONFIG.adminPassword,
      sessionSecret: PROD_CONFIG.sessionSecret,
    })
  })
})

describe('admin session tokens', () => {
  it('verifies a token signed with the configured secret', async () => {
    const expiresAt = Date.now() + 60_000
    const token = await signAdminToken(PROD_CONFIG.sessionSecret, expiresAt)
    expect(await verifyAdminToken(PROD_CONFIG.sessionSecret, token)).toBe(true)
  })

  it('rejects expired, tampered, and wrong-secret tokens', async () => {
    const now = 1_800_000_000_000
    const expiresAt = now + 60_000
    const token = await signAdminToken(PROD_CONFIG.sessionSecret, expiresAt)
    expect(await verifyAdminToken(PROD_CONFIG.sessionSecret, token, expiresAt + 1)).toBe(false)
    expect(await verifyAdminToken(PROD_CONFIG.sessionSecret, `${token}tamper`, now)).toBe(false)
    expect(await verifyAdminToken('x'.repeat(64), token, now)).toBe(false)
    expect(await verifyAdminToken(PROD_CONFIG.sessionSecret, undefined, now)).toBe(false)
  })

  it('rejects tokens forged with the retired hardcoded key', async () => {
    const expiresAt = Date.now() + 60_000
    const forged = await signAdminToken('admin@gmail.com:admin123456', expiresAt)
    expect(await verifyAdminToken(PROD_CONFIG.sessionSecret, forged)).toBe(false)
  })
})
