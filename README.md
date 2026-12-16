# Villa Senja

Website reservasi 5 unit villa (Nuxt 4) dengan pengecekan ketersediaan anti
double-booking, pembayaran simulasi, backoffice admin, dan notifikasi Telegram.

## Stack

- Nuxt 4 (Vue 3) + Nitro preset `cloudflare-module`
- Cloudflare Workers + D1 (SQLite) + Drizzle ORM
- Wrangler untuk dev binding lokal dan deploy

## Setup

```bash
npm install
npm run db:migrate:local   # buat tabel + seed 5 villa di D1 lokal
npm run dev               # http://localhost:3000
```

`npm install` menjalankan `nuxt prepare` (postinstall). Butuh Node 20+.

## Environment

Tidak ada credential default. Untuk development, salin `.dev.vars.example`
menjadi `.dev.vars` (sudah di-`.gitignore`) dan isi nilainya; `npm run dev`
(Nuxt) membaca `.env`, sedangkan wrangler membaca `.dev.vars`, jadi simpan
nilai yang sama di keduanya secara lokal.

| Variable | Fungsi |
| --- | --- |
| `NUXT_ADMIN_EMAIL` | Email login backoffice |
| `NUXT_ADMIN_PASSWORD_HASH` | Hash PBKDF2 password backoffice (bukan password asli) |
| `NUXT_SESSION_SECRET` | HMAC cookie admin, **minimal 32 karakter**, berbeda dari hash password |
| `NUXT_TELEGRAM_BOT_TOKEN` | Token bot Telegram (opsional) |
| `NUXT_TELEGRAM_CHAT_ID` | Chat/grup tujuan notifikasi (opsional) |

Buat secret dengan `openssl rand -hex 32`, dan buat hash password dengan:

```bash
npm run hash:password -- 'password-yang-kuat'
# -> pbkdf2-sha256$100000$<salt>$<hash>
```

Salin hasilnya ke `NUXT_ADMIN_PASSWORD_HASH` (jangan simpan password asli).
Tanpa `NUXT_ADMIN_EMAIL`, `NUXT_ADMIN_PASSWORD_HASH`, atau
`NUXT_SESSION_SECRET` yang valid, backoffice menolak login (HTTP 503) — tidak
ada fallback ke password demo.

Tanpa token/chat id, notifikasi Telegram dilewati tanpa error.

### Menyiapkan bot Telegram

1. Buat bot lewat [@BotFather](https://t.me/BotFather) → `/newbot` → salin token.
2. Kirim satu pesan ke bot/grup, lalu ambil chat id (mis. lewat
   `https://api.telegram.org/bot<TOKEN>/getUpdates`).
3. Isi `NUXT_TELEGRAM_BOT_TOKEN` dan `NUXT_TELEGRAM_CHAT_ID`.

## Backoffice

Buka `/admin` dan login dengan `NUXT_ADMIN_EMAIL` serta password yang
hash-nya tersimpan di `NUXT_ADMIN_PASSWORD_HASH`.
Semua endpoint `/api/admin/*` dilindungi middleware: tanpa session valid
dapat **401**, session valid tanpa role `admin` dapat **403**. Endpoint publik
(`/api/bookings/*`, `/api/villas/*`) tetap tanpa auth.

`POST /api/admin/logout-all` (admin only) mencabut **semua** session di semua
browser/device dengan menaikkan watermark `sessions_valid_after` di tabel
`auth_state`, lalu menghapus cookie pemanggil. Merotasi `NUXT_SESSION_SECRET`
juga otomatis membuat semua session lama invalid.

`/admin` adalah dashboard ringkasan (pendapatan, keterisian 30 hari, tamu
berikutnya), `/admin/bookings` untuk mengelola reservasi (pencarian, filter
status, dan paginasi di server), dan `/admin/villas`
untuk harga/kapasitas/status tampil villa serta galeri foto: menambah URL foto,
mengubah deskripsi, mengurutkan (foto pertama = cover), dan menghapus foto.
Dashboard memakai endpoint agregasi `/api/admin/dashboard`, dan daftar
reservasi memakai `/api/admin/bookings?status=&search=&page=&limit=`.

Foto contoh ada di `public/images/villas`. Admin bisa memakai path lokal
tersebut atau URL gambar eksternal. Upload file butuh storage (mis. R2) dan
belum disertakan.

## Proteksi & rate limit

- Endpoint baca publik (`/api/villas`, `/api/villas/:id`, `/api/villas/:id/availability`,
  dan `/api/bookings/:code`) memakai binding Cloudflare `PUBLIC_RATE_LIMIT`
  (`120` request / `60` detik) agar request panas tidak menulis ke D1; jika
  binding tidak tersedia (development/test) dipakai fallback tabel D1.
- Endpoint tulis memakai tabel `rate_limits` D1: login admin `10` / 10 menit,
  buat booking `15` / 10 menit, serta bayar/batal `20` / 5 menit. Permintaan
  berlebih dibalas `429` dengan header `Retry-After`.
- Satu email maksimal memiliki `2` reservasi `pending_payment` aktif; batas ini
  dicek di statement insert atomik yang sama dengan pengecekan bentrok tanggal.
- Masa inap maksimal `90` malam; validasi berlaku di form dan server.
- Respons menerapkan `Content-Security-Policy`, `Strict-Transport-Security`,
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
  `Permissions-Policy`, serta `Cache-Control: no-store` untuk API admin,
  booking, ketersediaan, dan halaman admin.

## Database

- Schema: `server/database/schema.ts`
- Migrasi: `server/database/migrations` (dipakai juga oleh Wrangler D1)
- `npm run db:generate` untuk migrasi baru dari schema
- `npm run db:migrate:local` / `db:migrate:remote` untuk menerapkan

Migrasi `0003_rapid_tombstone` membuat `auth_state`, `0004_misty_wrecking_crew`
membuat `rate_limits`, `10003_iso_timestamps` menormalkan timestamp
`bookings`/`villa_images` ke ISO 8601 UTC (membangun ulang kedua tabel dengan
data tetap dipertahankan), dan `10004_backfill_villa_images` melengkapi galeri
default villa pada database yang sempat hanya berisi satu foto per villa.
Jurnal Drizzle (`meta/_journal.json`) sudah disinkronkan sampai tag `10004`,
sehingga migrasi baru dari `db:generate` berikutnya dimulai sebagai `10005_*`
setelah seed/migrasi Wrangler.

## Testing

```bash
npm test          # sekali jalan
npm run test:watch
```

Test difokuskan ke aturan penting: bentrok tanggal (double booking),
kedaluwarsa pembayaran 15 menit, format tanggal/timezone, auth admin dan
privasi data tamu (401 tanpa sesi valid, sanitasi response booking publik),
konsistensi booking di D1 (race double-booking dibalas 409 dan booking
`expired`/`cancelled` tidak bisa dikonfirmasi ulang), serta handler admin
(paginasi/pencarian, dashboard teragregasi, rate limit, dan operasi galeri).
Test D1 memakai database lokal terisolasi, jadi data development tidak tersentuh.

CI GitHub Actions menjalankan `npm ci`, test, typecheck, production build, dan
audit dependency production. Dependabot memantau dependency npm dan GitHub
Actions.

## Deploy (Cloudflare)

Urutan yang disarankan (migrasi dan secret **sebelum** worker baru melayani
traffic):

```bash
# 1. Secret produksi (wajib untuk backoffice)
npx wrangler secret put NUXT_ADMIN_EMAIL
npx wrangler secret put NUXT_ADMIN_PASSWORD_HASH
npx wrangler secret put NUXT_SESSION_SECRET

# 2. Notifikasi Telegram (opsional)
npx wrangler secret put NUXT_TELEGRAM_BOT_TOKEN
npx wrangler secret put NUXT_TELEGRAM_CHAT_ID

# 3. Backup D1 production, lalu migrasi database
npm run db:migrate:remote

# 4. Build + deploy worker
npm run deploy
```

`NUXT_SESSION_SECRET` sebaiknya string acak panjang, misalnya hasil
`openssl rand -hex 32`. Jangan memakai password atau secret contoh di
production.

`wrangler.jsonc` mendaftarkan binding rate limit `PUBLIC_RATE_LIMIT`; deploy
`npm run deploy` akan menerapkannya bersama worker. Migrasi `10003` membangun
ulang tabel `bookings` dan `villa_images` untuk menormalkan timestamp, jadi
backup D1 sebelum menjalankannya di production.

Response booking publik hanya berisi field yang aman untuk tamu (kode, status,
tanggal, jumlah tamu/malam, total, countdown, ringkasan villa). Email, telepon,
catatan, nama tamu, dan id internal tidak pernah dikirim ke endpoint publik;
data lengkap hanya tersedia di endpoint admin yang terautentikasi.

Kalau `wrangler d1 list` belum menunjukkan database `villa-booking-ai`, buat
dulu dengan `npx wrangler d1 create villa-booking-ai` lalu samakan
`database_id` di `wrangler.jsonc`.

Pembayaran di aplikasi ini **simulasi** — tidak ada payment gateway.

Setelah reservasi dibuat, tamu punya **15 menit** untuk menyelesaikan
pembayaran. Jika lewat, reservasi otomatis menjadi `expired` saat diakses dan
tanggal villa dilepas lagi untuk dipesan orang lain. Admin bisa memperpanjang
15 menit atau mengonfirmasi manual dari backoffice.
