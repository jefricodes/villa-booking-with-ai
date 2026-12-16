import type { H3Event } from 'h3'

/** Escape guest/admin supplied text before using Telegram HTML parse mode. */
export function escapeTelegramHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function bindingValue(env: unknown, key: string): unknown {
  if (typeof env !== 'object' || env === null || !(key in env)) return undefined
  return (env as Record<string, unknown>)[key]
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
  const cloudflare = event.context.cloudflare
  const bindings = typeof cloudflare === 'object' && cloudflare !== null && 'env' in cloudflare
    ? cloudflare.env
    : undefined
  const candidates = [
    config.telegramBotToken,
    bindingValue(bindings, 'NUXT_TELEGRAM_BOT_TOKEN'),
    bindingValue(bindings, 'TELEGRAM_BOT_TOKEN'),
    process.env.TELEGRAM_BOT_TOKEN,
  ]
  const chatCandidates = [
    config.telegramChatId,
    bindingValue(bindings, 'NUXT_TELEGRAM_CHAT_ID'),
    bindingValue(bindings, 'TELEGRAM_CHAT_ID'),
    process.env.TELEGRAM_CHAT_ID,
  ]
  const token = candidates.find((value): value is string => typeof value === 'string' && value.length > 0)
  const chatId = chatCandidates.find((value): value is string => typeof value === 'string' && value.length > 0)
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
 * Schedule a notification without blocking the HTTP response. On Cloudflare
 * the execution context keeps the request alive until the promise settles;
 * notifyTelegram already swallows failures.
 */
export function scheduleTelegramNotification(event: H3Event, text: string): void {
  const promise = notifyTelegram(event, text)
  const cloudflare = event.context.cloudflare
  const cfContext = typeof cloudflare === 'object' && cloudflare !== null && 'context' in cloudflare
    ? cloudflare.context
    : undefined
  if (cfContext && typeof cfContext === 'object' && 'waitUntil' in cfContext && typeof cfContext.waitUntil === 'function') {
    cfContext.waitUntil(promise)
    return
  }
  void promise
}
