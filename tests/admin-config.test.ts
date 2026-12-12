import { describe, expect, it } from 'vitest'
import {
  ADMIN_PASSWORD_HASH_PATTERN,
  LEAKED_CREDENTIALS,
  MIN_SECRET_LENGTH,
  adminConfigProblems,
  isLeakedCredential,
} from '../server/utils/admin-config'

const VALID_HASH = `${'a'.repeat(32)}:${'b'.repeat(64)}`

const STRONG = {
  email: 'admin@villa-senja.example',
  passwordHash: VALID_HASH,
  sessionSecret: 'c'.repeat(MIN_SECRET_LENGTH),
}

describe('admin config (no default credentials)', () => {
  it('accepts a complete, strong configuration', () => {
    expect(adminConfigProblems(STRONG)).toEqual([])
  })

  it('reports every missing value instead of falling back to a default', () => {
    const problems = adminConfigProblems({})
    expect(problems).toHaveLength(3)
    expect(problems.join(' ')).toMatch(/NUXT_ADMIN_EMAIL/)
    expect(problems.join(' ')).toMatch(/NUXT_ADMIN_PASSWORD_HASH/)
    expect(problems.join(' ')).toMatch(/NUXT_SESSION_SECRET/)
  })

  it('treats a whitespace-only email as missing', () => {
    expect(adminConfigProblems({ ...STRONG, email: '   ' })).toContain('NUXT_ADMIN_EMAIL belum diset')
  })

  it('rejects a plaintext password: only a PBKDF2 hash is accepted', () => {
    const problems = adminConfigProblems({ ...STRONG, passwordHash: 'admin123456' })
    expect(problems.join(' ')).toMatch(/NUXT_ADMIN_PASSWORD_HASH tidak valid/)
    expect(ADMIN_PASSWORD_HASH_PATTERN.test('admin123456')).toBe(false)
  })

  it('rejects a malformed hash', () => {
    expect(ADMIN_PASSWORD_HASH_PATTERN.test(`${'a'.repeat(31)}:${'b'.repeat(64)}`)).toBe(false)
    expect(ADMIN_PASSWORD_HASH_PATTERN.test(`${'a'.repeat(32)}:${'b'.repeat(63)}`)).toBe(false)
    expect(ADMIN_PASSWORD_HASH_PATTERN.test('abc:def')).toBe(false)
    expect(ADMIN_PASSWORD_HASH_PATTERN.test(VALID_HASH)).toBe(true)
  })

  it('rejects the previously leaked session secret', () => {
    for (const leaked of LEAKED_CREDENTIALS) {
      const problems = adminConfigProblems({ ...STRONG, sessionSecret: leaked })
      expect(problems.join(' ')).toMatch(/sudah bocor/)
    }
  })

  it('rejects leaked values regardless of surrounding whitespace or case', () => {
    expect(isLeakedCredential(`  ${LEAKED_CREDENTIALS[0].toUpperCase()}  `)).toBe(true)
    expect(isLeakedCredential('something-else')).toBe(false)
  })

  it('enforces the session secret minimum length', () => {
    const shortSecret = adminConfigProblems({ ...STRONG, sessionSecret: 'c'.repeat(MIN_SECRET_LENGTH - 1) })
    expect(shortSecret.join(' ')).toMatch(/minimal 32 karakter/)
  })
})
