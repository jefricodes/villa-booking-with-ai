import { createApp, defineEventHandler, toWebHandler } from 'h3'
import type { EventHandler } from 'h3'

/**
 * Wrap a Nitro handler in a minimal H3 app and expose a web-standard fetch
 * call so tests exercise real readBody/cookie/query/param behaviour.
 */
export function createHandlerClient(
  handler: EventHandler,
  options: { params?: Record<string, string>, eventContext?: Record<string, unknown> } = {},
): (path: string, init?: RequestInit) => Promise<Response> {
  const app = createApp()
  app.use(defineEventHandler((event) => {
    event.context.params = options.params ?? {}
    if (options.eventContext) Object.assign(event.context, options.eventContext)
    return handler(event)
  }))
  const webHandler = toWebHandler(app)
  return (path, init) => webHandler(new Request(`http://localhost${path}`, init))
}
