import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

/**
 * Split a migration file into individual statements.
 *
 * Naive `sql.split(';')` breaks trigger bodies, whose statements are wrapped
 * in BEGIN … END. This tokenizer ignores semicolons inside string literals,
 * comments and BEGIN/END (or CASE/END) blocks, so `10002_booking_overlap_guard`
 * can be applied exactly like Wrangler does.
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = []
  let current = ''
  let i = 0
  let blockDepth = 0
  const isWordChar = (char: string | undefined) => !!char && /[A-Za-z0-9_]/.test(char)

  while (i < sql.length) {
    const char = sql[i]

    // Line comment.
    if (char === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++
      continue
    }

    // Block comment.
    if (char === '/' && sql[i + 1] === '*') {
      i += 2
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++
      i += 2
      continue
    }

    // Quoted literal/identifier: copy verbatim, honouring '' and "" escapes.
    if (char === '\'' || char === '"' || char === '`') {
      const quote = char
      current += char
      i++
      while (i < sql.length) {
        current += sql[i]
        if (sql[i] === quote) {
          if (sql[i + 1] === quote) {
            current += sql[i + 1]
            i += 2
            continue
          }
          i++
          break
        }
        i++
      }
      continue
    }

    if (char === ';' && blockDepth === 0) {
      statements.push(current.trim())
      current = ''
      i++
      continue
    }

    if (!isWordChar(sql[i - 1])) {
      const keyword = /^(BEGIN|CASE|END)\b/i.exec(sql.slice(i, i + 5))
      if (keyword) {
        const word = keyword[1].toUpperCase()
        if (word === 'END') blockDepth = Math.max(0, blockDepth - 1)
        else blockDepth++
        current += sql.slice(i, i + word.length)
        i += word.length
        continue
      }
    }

    current += char
    i++
  }

  if (current.trim()) statements.push(current.trim())
  return statements.filter(statement => statement.length > 0)
}

/** Apply every `server/database/migrations/*.sql` file, in Wrangler's order. */
export async function applyMigrations(d1: D1Database, migrationsDir = resolve(process.cwd(), 'server/database/migrations')): Promise<void> {
  const prefix = (name: string) => Number(name.match(/^\d+/)?.[0] ?? 0)
  const files = readdirSync(migrationsDir)
    .filter(name => name.endsWith('.sql'))
    .sort((a, b) => prefix(a) - prefix(b) || a.localeCompare(b))

  for (const file of files) {
    for (const statement of splitSqlStatements(readFileSync(join(migrationsDir, file), 'utf8'))) {
      await d1.prepare(statement).run()
    }
  }
}
