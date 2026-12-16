import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { drizzle } from 'drizzle-orm/d1'
import { getPlatformProxy } from 'wrangler'
import * as schema from '../../server/database/schema'
import type { AppDB } from '../../server/utils/db'

/** Minimal splitter for our migration files (line comments + `;` terminators). */
function splitStatements(sql: string): string[] {
  return sql
    .replace(/^\s*--.*$/gm, '')
    .split(/;\s*(?:\n|$)/)
    .map(statement => statement.trim())
    .filter(Boolean)
}

export interface TestDatabase {
  db: AppDB
  close(): Promise<void>
}

/**
 * Boot an isolated local D1 database via wrangler's platform proxy, apply all
 * migration SQL in Wrangler's numeric order, and return a Drizzle handle.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const persistDir = mkdtempSync(join(tmpdir(), 'villa-d1-'))
  const proxy = await getPlatformProxy<{ DB: Parameters<typeof drizzle>[0] }>({
    configPath: resolve(process.cwd(), 'wrangler.jsonc'),
    persist: { path: persistDir },
  })

  const migrationsDir = resolve(process.cwd(), 'server/database/migrations')
  const prefix = (name: string) => Number(name.match(/^\d+/)?.[0] ?? 0)
  const files = readdirSync(migrationsDir)
    .filter(name => name.endsWith('.sql'))
    .sort((a, b) => prefix(a) - prefix(b) || a.localeCompare(b))

  const rawDb = drizzle(proxy.env.DB)
  for (const file of files) {
    for (const statement of splitStatements(readFileSync(join(migrationsDir, file), 'utf8'))) {
      await rawDb.run(statement)
    }
  }

  const db = drizzle(proxy.env.DB, { schema }) as unknown as AppDB
  return {
    db,
    async close() {
      await proxy.dispose()
      rmSync(persistDir, { recursive: true, force: true })
    },
  }
}
