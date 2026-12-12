#!/usr/bin/env node
/**
 * Rotate NUXT_SESSION_SECRET, which immediately invalidates every admin
 * session that was signed with the previous value (all browsers must log in
 * again).
 *
 * Usage:
 *   npm run session:rotate              # update .env for local development
 *   node scripts/rotate-session-secret.mjs --print > /tmp/secret
 *   node scripts/rotate-session-secret.mjs --print | npx wrangler secret put NUXT_SESSION_SECRET
 *
 * Notes:
 * - The secret is separate from the admin password; the password is never
 *   used as a signing key.
 * - `--print` writes only the new secret to stdout so it can be piped.
 */

import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

const KEY = 'NUXT_SESSION_SECRET'
const FILE = process.env.ENV_FILE || '.env'
const MIN_BYTES = 32 // 64 hex characters, above the 32-char minimum

const printOnly = process.argv.includes('--print')
const secret = randomBytes(MIN_BYTES).toString('hex')

if (printOnly) {
  process.stdout.write(secret)
  process.exit(0)
}

const existing = existsSync(FILE) ? readFileSync(FILE, 'utf8') : ''
const lines = existing.split('\n')
let replaced = false

const updated = lines.map((line) => {
  if (new RegExp(`^${KEY}=`).test(line)) {
    replaced = true
    return `${KEY}=${secret}`
  }
  return line
})

if (!replaced) {
  if (updated.length && updated[updated.length - 1] !== '') updated.push('')
  updated.push(`${KEY}=${secret}`)
}

writeFileSync(FILE, `${updated.join('\n').replace(/\n+$/, '')}\n`)
chmodSync(FILE, 0o600)

console.log(`✅ ${KEY} baru dibuat (${secret.length} karakter) dan disimpan di ${FILE}.`)
console.log('   Semua cookie admin yang lama sekarang tidak valid.')
console.log('')
console.log('Lokal: restart `npm run dev` agar nilai baru dipakai.')
console.log('Production (langsung berlaku, tanpa build ulang):')
console.log(`   node scripts/rotate-session-secret.mjs --print | npx wrangler secret put ${KEY}`)
