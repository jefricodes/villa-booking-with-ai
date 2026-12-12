/**
 * Validation for the admin backoffice configuration.
 *
 * There are no built-in default credentials: everything comes from
 * environment variables / Cloudflare secrets. Kept free of h3/Nuxt imports so
 * it can be unit tested.
 */

export interface AdminConfigInput {
  email?: string | null
  passwordHash?: string | null
  sessionSecret?: string | null
}

/**
 * Values that were committed to git in earlier revisions and must be treated
 * as compromised. They are rejected even if someone configures them again.
 */
export const LEAKED_CREDENTIALS = [
  'admin123456',
  'dev-only-secret-change-me',
] as const

/** Minimum length of the source password before it is hashed (guidance for `npm run admin:hash`). */
export const MIN_PASSWORD_LENGTH = 6
export const MIN_SECRET_LENGTH = 32

/**
 * `saltHex:hashHex` as produced by `hashPassword()` in `server/utils/password.ts`
 * (PBKDF2-SHA256, 100000 iterations, 16-byte salt, 32-byte hash).
 */
export const ADMIN_PASSWORD_HASH_PATTERN = /^[0-9a-f]{32}:[0-9a-f]{64}$/i

export function isLeakedCredential(value: string): boolean {
  const normalized = value.trim().toLowerCase()
  return LEAKED_CREDENTIALS.some(leaked => leaked === normalized)
}

/**
 * Returns every configuration problem. An empty array means the backoffice
 * may start; anything else disables admin access (HTTP 503) instead of
 * falling back to a weak default.
 */
export function adminConfigProblems(input: AdminConfigInput): string[] {
  const problems: string[] = []
  const email = (input.email ?? '').trim()
  const passwordHash = (input.passwordHash ?? '').trim()
  const sessionSecret = input.sessionSecret ?? ''

  if (!email) {
    problems.push('NUXT_ADMIN_EMAIL belum diset')
  }

  if (!passwordHash) {
    problems.push('NUXT_ADMIN_PASSWORD_HASH belum diset (buat dengan `npm run admin:hash`)')
  }
  else if (!ADMIN_PASSWORD_HASH_PATTERN.test(passwordHash)) {
    problems.push('NUXT_ADMIN_PASSWORD_HASH tidak valid (format saltHex:hashHex)')
  }

  if (!sessionSecret) {
    problems.push('NUXT_SESSION_SECRET belum diset')
  }
  else if (isLeakedCredential(sessionSecret)) {
    problems.push('NUXT_SESSION_SECRET memakai nilai lama yang sudah bocor')
  }
  else if (sessionSecret.length < MIN_SECRET_LENGTH) {
    problems.push(`NUXT_SESSION_SECRET minimal ${MIN_SECRET_LENGTH} karakter`)
  }

  return problems
}
