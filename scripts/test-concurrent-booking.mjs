#!/usr/bin/env node
/**
 * Local proof that two simultaneous bookings cannot both win the same dates.
 *
 * It fires two identical requests (same villa, same dates) at the same moment
 * through the real HTTP API, then reads D1 directly to show that only one row
 * exists. Expected result: one `201 Created` and one `409 Conflict`.
 *
 * Usage (dev server must be running: `npm run dev`):
 *   npm run test:concurrent
 *   npm run test:concurrent -- --rounds 5
 *   npm run test:concurrent -- --url http://localhost:3001
 *   npm run test:concurrent -- --wrangler-env staging   # only if the server emulates staging
 *
 * The script reads the local D1 file of the same environment the dev server
 * emulates (default `dev`), never a remote database.
 *
 * Exit code is 0 only when every round produced exactly 201 + 409 and exactly
 * one database row. Test rows are removed before exiting.
 */

import { execFileSync } from 'node:child_process'

const args = process.argv.slice(2)
const flag = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index === -1 ? fallback : args[index + 1]
}

const BASE_URL = (flag('url', process.env.BASE_URL ?? 'http://localhost:3000')).replace(/\/$/, '')
const ROUNDS = Number(flag('rounds', '1'))
// `npm run dev` emulates the "dev" environment, so read the same local D1 file.
const WRANGLER_ENV = flag('wrangler-env', 'dev')
const DB_NAME = 'villa-booking-dev'
const MARKER = 'concurrency-test'
const STAMP = Date.now()

const results = []
let createdCodes = []
let failures = 0

function pass(message) {
  console.log(`  \u2713 ${message}`)
}

function fail(message) {
  failures++
  console.log(`  \u2717 ${message}`)
}

function check(condition, message) {
  if (condition) pass(message)
  else fail(message)
}

function isoDate(offsetDays) {
  const date = new Date()
  date.setUTCHours(0, 0, 0, 0)
  date.setUTCDate(date.getUTCDate() + offsetDays)
  return date.toISOString().slice(0, 10)
}

function addDays(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function overlaps(aIn, aOut, bIn, bOut) {
  return aIn < bOut && aOut > bIn
}

/** Read the local D1 database (wrangler --json writes pure JSON to stdout). */
function d1(sql) {
  const output = execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', DB_NAME, '--local', '--json', '--env', WRANGLER_ENV, '--command', sql],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  )
  const parsed = JSON.parse(output)
  return parsed[0]?.results ?? []
}

function sqlString(value) {
  return `'${String(value).replace(/'/g, '\'\'')}'`
}

async function waitForServer() {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE_URL}/api/villas`)
      if (response.ok) return
    }
    catch {
      // Server not up yet.
    }
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  throw new Error(`Server tidak merespons di ${BASE_URL}. Jalankan \`npm run dev\` dulu.`)
}

/** GET with a couple of retries: a dev server can be busy reloading. */
async function getJson(path, attempts = 4) {
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(`${BASE_URL}${path}`)
      if (response.ok) return await response.json()
      lastError = new Error(`${path} -> HTTP ${response.status}`)
    }
    catch (error) {
      lastError = error
    }
    if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, 1000))
  }
  throw lastError
}

async function pickFreeRange() {
  const villas = await getJson('/api/villas')
  const villa = villas.find((item) => item.capacity >= 2) ?? villas[0]

  // Walk forward a week at a time until a 2-night range is free.
  for (let offset = 45; offset < 400; offset += 7) {
    const checkIn = isoDate(offset)
    const checkOut = addDays(checkIn, 2)
    const detail = await getJson(`/api/villas/${villa.id}`)
    const booked = detail.bookedRanges ?? []
    if (!booked.some(range => overlaps(checkIn, checkOut, range.checkIn, range.checkOut))) {
      return { villa, checkIn, checkOut }
    }
  }
  throw new Error('Tidak menemukan tanggal kosong untuk pengujian.')
}

function bookingPayload(villaId, checkIn, checkOut, guest) {
  return {
    villaId,
    guestName: `Tamu ${guest}`,
    guestEmail: `${MARKER}-${guest}-${STAMP}@example.com`,
    guestPhone: '081234567890',
    checkIn,
    checkOut,
    guests: 2,
  }
}

async function book(payload) {
  const startedAt = performance.now()
  const response = await fetch(`${BASE_URL}/api/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = await response.json().catch(() => ({}))
  return {
    guest: payload.guestName,
    status: response.status,
    body,
    durationMs: Math.round(performance.now() - startedAt),
  }
}

async function runRound(round) {
  const { villa, checkIn, checkOut } = await pickFreeRange()
  console.log(`\nRound ${round}: villa #${villa.id} ${villa.name}, ${checkIn} -> ${checkOut}`)

  // Both requests leave at the same moment, with identical dates.
  const [first, second] = await Promise.all([
    book(bookingPayload(villa.id, checkIn, checkOut, 'A')),
    book(bookingPayload(villa.id, checkIn, checkOut, 'B')),
  ])
  const pair = [first, second]

  for (const result of pair) {
    const detail = result.status === 201
      ? `kode ${result.body.code}`
      : `"${result.body.statusMessage ?? ''}"`
    console.log(`  ${result.guest} -> HTTP ${result.status} ${detail} (${result.durationMs} ms)`)
  }

  const statuses = pair.map(result => result.status).sort()
  const winner = pair.find(result => result.status === 201)
  const loser = pair.find(result => result.status !== 201)

  check(statuses[0] === 201 && statuses[1] === 409, 'tepat satu request mendapat 201, satu lagi 409 Conflict')
  check(!!winner?.body.code, 'request pemenang mengembalikan kode reservasi')
  check(!loser || !('code' in loser.body), 'respons 409 tidak membocorkan kode booking tamu lain')

  // Read the database directly instead of trusting the HTTP responses.
  const rows = d1(`
    SELECT code, guest_name, status, check_in, check_out
    FROM bookings
    WHERE villa_id = ${villa.id}
      AND check_in < ${sqlString(checkOut)}
      AND check_out > ${sqlString(checkIn)}
  `)

  console.log(`  D1 mengembalikan ${rows.length} baris untuk tanggal itu:`)
  for (const row of rows) {
    console.log(`    - ${row.code} | ${row.guest_name} | ${row.status} | ${row.check_in} -> ${row.check_out}`)
  }

  check(rows.length === 1, 'database berisi tepat 1 reservasi untuk villa + tanggal tersebut')
  check(rows[0]?.code === winner?.body.code, 'baris di database adalah milik request yang menang')
  check(rows[0]?.status === 'pending_payment', 'status baris tersimpan = pending_payment')

  if (winner?.body.code) createdCodes.push(winner.body.code)
  results.push({ checkIn, checkOut, villaId: villa.id, statuses, rows: rows.length })
}

function cleanup() {
  // Remove every row this script created, by marker and by code.
  try {
    d1(`DELETE FROM bookings WHERE guest_email LIKE ${sqlString(`${MARKER}-%`)}`)
    for (const code of createdCodes) {
      d1(`DELETE FROM bookings WHERE code = ${sqlString(code)}`)
    }
    const remaining = d1(`SELECT COUNT(*) AS total FROM bookings WHERE guest_email LIKE ${sqlString(`${MARKER}-%`)}`)
    const total = remaining[0]?.total ?? 0
    if (total === 0) pass('data uji dibersihkan (0 baris tersisa)')
    else fail(`masih ada ${total} baris data uji`)
  }
  catch (error) {
    fail(`gagal membersihkan data uji: ${error.message}`)
  }
}

async function main() {
  if (!Number.isInteger(ROUNDS) || ROUNDS < 1) {
    throw new Error('--rounds harus bilangan bulat >= 1')
  }

  console.log(`Target: ${BASE_URL}`)
  console.log('Menunggu server...')
  await waitForServer()
  console.log('Server siap.')

  for (let round = 1; round <= ROUNDS; round++) {
    await runRound(round)
  }

  cleanup()

  console.log(`\n${'─'.repeat(64)}`)
  if (failures === 0) {
    console.log(`HASIL: ${ROUNDS} round lolos — 201 + 409, dan selalu hanya 1 baris di D1.`)
    process.exit(0)
  }
  console.log(`HASIL: ${failures} pemeriksaan gagal.`)
  process.exit(1)
}

main().catch((error) => {
  console.error(`\nGAGAL: ${error.message}`)
  try {
    cleanup()
  }
  catch {}
  process.exit(1)
})
