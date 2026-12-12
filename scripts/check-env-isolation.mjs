#!/usr/bin/env node
/**
 * Guard against the "two hostnames, one database" failure mode.
 *
 * Reads wrangler.jsonc, treats the top-level block as production, and asserts
 * that every environment points at a distinct D1 database (and a distinct
 * Worker name). Run by `npm run deploy*` before building, or on its own with
 * `npm run check:env`.
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const CONFIG_PATH = resolve(process.cwd(), 'wrangler.jsonc')
const REQUIRED_ENVS = ['dev', 'staging']

/** Minimal JSONC reader: strips // and block comments plus trailing commas. */
function parseJsonc(text) {
  let output = ''
  let inString = false
  let escaped = false

  for (let i = 0; i < text.length; i++) {
    const char = text[i]

    if (inString) {
      output += char
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }

    if (char === '"') {
      inString = true
      output += char
      continue
    }

    if (char === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
      output += '\n'
      continue
    }

    if (char === '/' && text[i + 1] === '*') {
      i += 2
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++
      i++
      continue
    }

    output += char
  }

  return JSON.parse(output.replace(/,\s*([}\]])/g, '$1'))
}

function fail(lines) {
  console.error('\nEnvironment isolation check FAILED\n')
  for (const line of lines) console.error(`  ✗ ${line}`)
  console.error('\nSetiap environment wajib punya database D1 sendiri di wrangler.jsonc.')
  console.error('Jangan pernah menyalin database_id antar environment.\n')
  process.exit(1)
}

let config
try {
  config = parseJsonc(readFileSync(CONFIG_PATH, 'utf8'))
}
catch (error) {
  fail([`tidak bisa membaca ${CONFIG_PATH}: ${error.message}`])
}

const environments = [
  {
    env: 'production',
    worker: config.name,
    database: config.d1_databases?.[0],
    vars: config.vars ?? {},
    isDefault: true,
  },
  ...Object.entries(config.env ?? {}).map(([env, block]) => ({
    env,
    worker: block?.name,
    database: block?.d1_databases?.[0],
    vars: block?.vars ?? {},
    isDefault: false,
  })),
]

const problems = []
const seenNames = new Map()
const seenIds = new Map()
const seenWorkers = new Map()

for (const { env, worker, database, vars } of environments) {
  if (!worker) problems.push(`env "${env}" tidak punya nama Worker (name)`)
  if (!database) {
    problems.push(`env "${env}" tidak punya binding D1 (d1_databases)`)
    continue
  }
  if (database.binding !== 'DB') {
    problems.push(`env "${env}" memakai binding "${database.binding}", seharusnya "DB"`)
  }
  if (!database.database_name) problems.push(`env "${env}" tidak punya database_name`)
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(database.database_id ?? '')) {
    problems.push(`env "${env}" punya database_id yang tidak valid: ${database.database_id ?? '(kosong)'}`)
  }
  if (!database.migrations_dir) problems.push(`env "${env}" tidak punya migrations_dir`)

  // /health reports these vars, so they must not drift from the real bindings.
  if (!vars.APP_ENV) problems.push(`env "${env}" tidak punya vars.APP_ENV`)
  if (vars.WORKER_NAME !== worker) {
    problems.push(`env "${env}" vars.WORKER_NAME "${vars.WORKER_NAME ?? '(kosong)'}" tidak sama dengan name "${worker}"`)
  }
  if (vars.D1_DATABASE_NAME !== database.database_name) {
    problems.push(
      `env "${env}" vars.D1_DATABASE_NAME "${vars.D1_DATABASE_NAME ?? '(kosong)'}" `
      + `tidak sama dengan database_name "${database.database_name}"`,
    )
  }

  if (worker) {
    if (seenWorkers.has(worker)) {
      problems.push(`Worker "${worker}" dipakai oleh env "${seenWorkers.get(worker)}" dan "${env}"`)
    }
    else {
      seenWorkers.set(worker, env)
    }
  }

  if (database.database_name) {
    if (seenNames.has(database.database_name)) {
      problems.push(
        `database "${database.database_name}" dipakai oleh env `
        + `"${seenNames.get(database.database_name)}" dan "${env}"`,
      )
    }
    else {
      seenNames.set(database.database_name, env)
    }
  }

  if (database.database_id) {
    if (seenIds.has(database.database_id)) {
      problems.push(
        `database_id ${database.database_id} dipakai oleh env `
        + `"${seenIds.get(database.database_id)}" dan "${env}"`,
      )
    }
    else {
      seenIds.set(database.database_id, env)
    }
  }
}

for (const required of REQUIRED_ENVS) {
  if (!environments.some(environmentItem => environmentItem.env === required)) {
    problems.push(`environment "${required}" belum didefinisikan (env.${required})`)
  }
}

if (problems.length > 0) fail(problems)

const rows = environments.map(({ env, worker, database, isDefault }) => [
  isDefault ? `${env} (default)` : env,
  worker,
  database.database_name,
  database.database_id,
])

const header = ['ENV', 'WORKER', 'D1 DATABASE', 'DATABASE_ID']
const widths = header.map((title, index) => Math.max(title.length, ...rows.map(row => row[index].length)))
const format = row => row.map((cell, index) => cell.padEnd(widths[index])).join('  ').trimEnd()

console.log('\nEnvironment isolation OK — setiap environment punya database sendiri:\n')
console.log(`  ${format(header)}`)
console.log(`  ${widths.map(width => '─'.repeat(width)).join('  ')}`)
for (const row of rows) console.log(`  ${format(row)}`)
console.log('')
