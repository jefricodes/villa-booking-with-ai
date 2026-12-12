import { execSync } from 'node:child_process'

/**
 * Short git commit of the code being built, shown by GET /health. `-dirty`
 * means the working tree had uncommitted changes at build time.
 */
function buildCommit(): string {
  try {
    const sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
    const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim().length > 0
    return dirty ? `${sha}-dirty` : sha
  }
  catch {
    return 'unknown'
  }
}

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  css: ['~/assets/css/main.css'],
  // The whole site is written in Indonesian. Declaring it explicitly stops
  // browsers (e.g. Chrome auto-translate) from guessing the language and
  // machine-translating the UI for visitors whose browser locale differs.
  app: {
    head: {
      htmlAttrs: { lang: 'id' },
      meta: [{ name: 'google', content: 'notranslate' }],
    },
  },
  nitro: {
    preset: 'cloudflare-module',
    // Local dev emulates the "dev" environment bindings from wrangler.jsonc
    // (DB -> villa-booking-dev). It must never pick up the production block.
    // Staging and production are only selected by `wrangler --env` on deploy.
    cloudflare: {
      dev: {
        environment: 'dev',
      },
    },
  },
  // Booking/admin responses contain guest data; never let a browser or proxy
  // reuse them.
  routeRules: {
    '/api/admin/**': { headers: { 'cache-control': 'no-store' } },
    '/api/bookings/**': { headers: { 'cache-control': 'no-store' } },
    '/bookings/**': { headers: { 'cache-control': 'no-store' } },
    '/admin/**': { headers: { 'cache-control': 'no-store' } },
    '/health': { headers: { 'cache-control': 'no-store' } },
    '/info': { headers: { 'cache-control': 'no-store' } },
  },
  runtimeConfig: {
    // Short git commit embedded at build time; reported by GET /health.
    buildCommit: buildCommit(),
    // No default credentials: admin access is disabled (503) until all three
    // are provided via environment variables or Cloudflare secrets.
    adminEmail: '',
    // PBKDF2 hash (`saltHex:hashHex`) from `npm run admin:hash`, never plaintext.
    adminPasswordHash: '',
    // Signing key for the admin session JWT (HS256), never the password.
    sessionSecret: '',
    // Optional AES-GCM key for server/utils/crypto.ts (min. 32 chars).
    encryptionKey: '',
    // Set NUXT_TELEGRAM_BOT_TOKEN and NUXT_TELEGRAM_CHAT_ID to enable notifications.
    telegramBotToken: '',
    telegramChatId: '',
  },
})
