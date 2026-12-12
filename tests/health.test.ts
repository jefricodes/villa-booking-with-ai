import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

/**
 * GET /health must identify the deployment (Worker, environment, git commit,
 * D1 database) without leaking anything else. Values come from the runtime
 * bindings/vars, never from hardcoded strings.
 */

let runtimeConfig: Record<string, unknown> = {}
let handler: (event: any) => any

beforeAll(async () => {
  vi.stubGlobal('defineEventHandler', (h: unknown) => h)
  vi.stubGlobal('useRuntimeConfig', () => runtimeConfig)
  handler = (await import('../server/routes/health.get')).default as any
})

afterEach(() => {
  runtimeConfig = {}
  delete (globalThis as any).__env__
})

function event(env: Record<string, unknown>) {
  return { context: { cloudflare: { env } } }
}

describe('GET /health', () => {
  it('reports the Worker, environment, commit and D1 database', async () => {
    runtimeConfig = { buildCommit: 'abc1234' }

    const body = await handler(event({
      WORKER_NAME: 'villa-booking-dev',
      APP_ENV: 'dev',
      D1_DATABASE_NAME: 'villa-booking-dev',
    }))

    expect(body).toMatchObject({
      ok: true,
      worker: 'villa-booking-dev',
      environment: 'dev',
      commit: 'abc1234',
      database: 'villa-booking-dev',
    })
    expect(body.message).toContain('Halo, saya Worker villa-booking-dev (dev)')
    expect(body.message).toContain('versi commit git abc1234')
    expect(body.message).toContain('Database D1 bernama villa-booking-dev')
  })

  it('does not expose anything beyond the identity fields', async () => {
    runtimeConfig = { buildCommit: 'abc1234' }

    const body = await handler(event({
      WORKER_NAME: 'villa-booking',
      APP_ENV: 'production',
      D1_DATABASE_NAME: 'villa-booking-ai',
    }))

    expect(Object.keys(body).sort()).toEqual(['commit', 'database', 'environment', 'message', 'ok', 'worker'])
  })

  it('falls back to "unknown" instead of crashing when bindings are absent', async () => {
    const body = await handler({ context: {} })

    expect(body).toMatchObject({
      ok: true,
      worker: 'unknown',
      environment: 'unknown',
      commit: 'unknown',
      database: 'unknown',
    })
  })
})
