#!/usr/bin/env node
import { pbkdf2Sync, randomBytes } from 'node:crypto'

/**
 * Generates the value for NUXT_ADMIN_PASSWORD_HASH.
 *
 *   npm run hash:password -- 'my strong password'
 *
 * Format (verified by server/utils/auth.ts with Web Crypto):
 *   pbkdf2-sha256$<iterations>$<saltHex>$<hashHex>
 *
 * Set PBKDF2_ITERATIONS to override the default. The verifier accepts
 * 10.000 - 100.000 iterations: 100.000 is the maximum supported by
 * Cloudflare Workers' Web Crypto implementation.
 */
const DEFAULT_ITERATIONS = 100_000
const MIN_ITERATIONS = 10_000
const MAX_ITERATIONS = 100_000
const SALT_BYTES = 16
const KEY_BYTES = 32

const password = process.argv[2] ?? process.env.ADMIN_PASSWORD
if (!password) {
  console.error("Usage: npm run hash:password -- 'your-strong-password'")
  process.exit(1)
}

const iterations = Number(process.env.PBKDF2_ITERATIONS ?? DEFAULT_ITERATIONS)
if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
  console.error(`PBKDF2_ITERATIONS must be an integer between ${MIN_ITERATIONS} and ${MAX_ITERATIONS}.`)
  process.exit(1)
}

const salt = randomBytes(SALT_BYTES)
const hash = pbkdf2Sync(password, salt, iterations, KEY_BYTES, 'sha256')
console.log(`pbkdf2-sha256$${iterations}$${salt.toString('hex')}$${hash.toString('hex')}`)
