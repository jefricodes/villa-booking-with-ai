/**
 * Deployment identity, for debugging: which Worker, which environment, which
 * git commit and which D1 database is this instance actually using?
 *
 * The Worker name, environment and database name come from `vars` in
 * wrangler.jsonc (the real runtime bindings), not from hardcoded strings;
 * `npm run check:env` fails the deploy if those vars drift from the actual
 * Worker/D1 configuration. The commit is embedded at build time.
 *
 * Public on purpose: it must not reveal guest data or secrets.
 */
export default defineEventHandler((event) => {
  const env = (((event.context.cloudflare as any)?.env ?? (globalThis as any).__env__) ?? {}) as Record<string, unknown>

  const worker = String(env.WORKER_NAME ?? 'unknown')
  const environment = String(env.APP_ENV ?? 'unknown')
  const database = String(env.D1_DATABASE_NAME ?? 'unknown')
  const commit = String(useRuntimeConfig(event).buildCommit ?? 'unknown')

  return {
    ok: true,
    message:
      `Halo, saya Worker ${worker} (${environment}), versi commit git ${commit}, `
      + `dan saya sedang terhubung ke Database D1 bernama ${database}.`,
    worker,
    environment,
    commit,
    database,
  }
})
