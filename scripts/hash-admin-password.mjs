#!/usr/bin/env node
/**
 * Generate the value for NUXT_ADMIN_PASSWORD_HASH.
 *
 * Usage:
 *   node scripts/hash-admin-password.mjs 'my-long-admin-password'
 *   printf '%s' "$NUXT_ADMIN_PASSWORD" | node scripts/hash-admin-password.mjs
 *
 * Output format matches `hashPassword()` in server/utils/password.ts:
 * PBKDF2-SHA256, 100000 iterations, 16-byte salt, 32-byte hash -> saltHex:hashHex.
 */

import { readFileSync } from 'node:fs'
import { webcrypto as crypto } from 'node:crypto'

const MIN_LENGTH = 6
const password = process.argv[2] ?? readFileSync(0, 'utf8').replace(/\r?\n$/, '')

if (password.length < MIN_LENGTH) {
  console.error(`Password minimal ${MIN_LENGTH} karakter.`)
  process.exit(1)
}

const encoder = new TextEncoder()
const salt = crypto.getRandomValues(new Uint8Array(16))
const keyMaterial = await crypto.subtle.importKey(
  'raw',
  encoder.encode(password),
  { name: 'PBKDF2' },
  false,
  ['deriveBits'],
)
const derivedBits = await crypto.subtle.deriveBits(
  { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
  keyMaterial,
  256,
)

const hex = bytes => Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('')
console.log(`${hex(salt)}:${hex(new Uint8Array(derivedBits))}`)
