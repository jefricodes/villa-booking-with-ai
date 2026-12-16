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
    preset: 'cloudflare-module'
  },
  // Booking/admin responses contain guest data; never let a browser or proxy
  // reuse them. Dynamic public villa responses (availability/booked ranges)
  // are no-store too; security headers apply site-wide.
  routeRules: {
    '/**': {
      headers: {
        'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
        'strict-transport-security': 'max-age=31536000; includeSubDomains',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'strict-origin-when-cross-origin',
        'x-frame-options': 'DENY',
        'permissions-policy': 'camera=(), microphone=(), geolocation=()',
      },
    },
    '/api/admin/**': { headers: { 'cache-control': 'no-store' } },
    '/api/bookings/**': { headers: { 'cache-control': 'no-store' } },
    '/api/villas/**': { headers: { 'cache-control': 'no-store' } },
    '/bookings/**': { headers: { 'cache-control': 'no-store' } },
    '/admin/**': { headers: { 'cache-control': 'no-store' } },
  },
  runtimeConfig: {
    // Development falls back to documented demo credentials only when
    // import.meta.dev is true. Production builds fail closed (HTTP 503) until
    // NUXT_ADMIN_EMAIL, NUXT_ADMIN_PASSWORD, and NUXT_SESSION_SECRET are set
    // to non-development values (session secret >= 32 chars).
    adminEmail: '',
    adminPassword: '',
    sessionSecret: '',
    // Set NUXT_TELEGRAM_BOT_TOKEN and NUXT_TELEGRAM_CHAT_ID to enable notifications.
    telegramBotToken: '',
    telegramChatId: '',
  },
})
