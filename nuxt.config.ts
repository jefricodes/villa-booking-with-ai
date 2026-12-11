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
  // reuse them.
  routeRules: {
    '/api/admin/**': { headers: { 'cache-control': 'no-store' } },
    '/api/bookings/**': { headers: { 'cache-control': 'no-store' } },
    '/bookings/**': { headers: { 'cache-control': 'no-store' } },
    '/admin/**': { headers: { 'cache-control': 'no-store' } },
  },
  runtimeConfig: {
    // Dev-only fallbacks. A production build refuses admin access while these
    // defaults are active, so set NUXT_ADMIN_PASSWORD and NUXT_SESSION_SECRET
    // as Cloudflare secrets before deploying.
    adminPassword: 'admin123',
    sessionSecret: 'dev-only-secret-change-me',
    // Set NUXT_TELEGRAM_BOT_TOKEN and NUXT_TELEGRAM_CHAT_ID to enable notifications.
    telegramBotToken: '',
    telegramChatId: '',
  },
})
