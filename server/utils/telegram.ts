import type { H3Event } from 'h3'

/** Escape guest/admin supplied text before using Telegram HTML parse mode. */
export function escapeTelegramHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * Send a Telegram message when a bot token and chat id are configured.
 * Failures never break the booking flow.
 */
export async function notifyTelegram(event: H3Event, text: string): Promise<boolean> {
  const config = useRuntimeConfig(event)
  // NUXT_* is the documented name; the bare names support workers that were
  // configured before the runtimeConfig mapping existed. Read the Worker
  // bindings directly so this also works when process.env is not populated.
  const bindings = (event.context as any)?.cloudflare?.env ?? {}
  const token = config.telegramBotToken
    || bindings.NUXT_TELEGRAM_BOT_TOKEN
    || bindings.TELEGRAM_BOT_TOKEN
    || process.env.TELEGRAM_BOT_TOKEN
  const chatId = config.telegramChatId
    || bindings.NUXT_TELEGRAM_CHAT_ID
    || bindings.TELEGRAM_CHAT_ID
    || process.env.TELEGRAM_CHAT_ID
  if (!token || !chatId) return false

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(5000),
    })
    return response.ok
  }
  catch (error) {
    console.error('Telegram notification failed', error)
    return false
  }
}

/**
 * FIX(perf): notifications must not delay the booking/payment response, and a
 * slow Telegram API must never keep a guest waiting. `event.waitUntil` (Nitro)
 * keeps the promise alive after the response; the fallback covers plain h3
 * (tests) where it does not exist.
 */
export function notifyTelegramInBackground(event: H3Event, text: string): void {
  const task = notifyTelegram(event, text)
  const waitUntil = (event as H3Event & { waitUntil?: (promise: Promise<unknown>) => void }).waitUntil
  if (typeof waitUntil === 'function') {
    waitUntil.call(event, task)
    return
  }
  void task
}
