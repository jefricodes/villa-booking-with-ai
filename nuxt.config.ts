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
    // Overridden by NUXT_ADMIN_EMAIL / NUXT_ADMIN_PASSWORD from .env or
    // Cloudflare secrets. The auth utility falls back to built-in defaults.
    adminEmail: '',
    adminPassword: '',
    // Set NUXT_TELEGRAM_BOT_TOKEN and NUXT_TELEGRAM_CHAT_ID to enable notifications.
    telegramBotToken: '',
    telegramChatId: '',
  },
})
