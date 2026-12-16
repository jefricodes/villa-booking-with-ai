// https://nuxt.com/docs/api/configuration/nuxt-config
const isProduction = process.env.NODE_ENV === 'production'
const contentSecurityPolicy = isProduction
  ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  : "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' ws: wss:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: !isProduction },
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
  },
  // Booking/admin responses contain guest data; never let a browser or proxy
  // reuse them. Public villa availability/booked ranges are dynamic too.
  routeRules: {
    '/api/admin/**': { headers: { 'cache-control': 'no-store' } },
    '/api/bookings/**': { headers: { 'cache-control': 'no-store' } },
    '/api/villas/**': { headers: { 'cache-control': 'no-store' } },
    '/bookings/**': { headers: { 'cache-control': 'no-store' } },
    '/admin/**': { headers: { 'cache-control': 'no-store' } },
    '/**': {
      headers: {
        'content-security-policy': contentSecurityPolicy,
        'strict-transport-security': 'max-age=31536000; includeSubDomains',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'strict-origin-when-cross-origin',
        'x-frame-options': 'DENY',
        'permissions-policy': 'camera=(), microphone=(), geolocation=()',
      },
    },
  },
  runtimeConfig: {
    // Required in every environment (no defaults): set them in .dev.vars
    // locally and with `wrangler secret put` in production.
    // NUXT_ADMIN_EMAIL / NUXT_ADMIN_PASSWORD_HASH: backoffice login. The hash is
    // generated with `npm run hash:password -- '<password>'`, never the password.
    // NUXT_SESSION_SECRET: HMAC key for the admin cookie, min 32 characters and
    // separate from the password hash.
    adminEmail: '',
    adminPasswordHash: '',
    sessionSecret: '',
    // Set NUXT_TELEGRAM_BOT_TOKEN and NUXT_TELEGRAM_CHAT_ID to enable notifications.
    telegramBotToken: '',
    telegramChatId: '',
  },
})
