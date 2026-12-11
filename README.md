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

Buat `.env` (opsional, untuk dev) atau set secret di Cloudflare:

| Variable | Default (dev) | Fungsi |
| --- | --- | --- |
| `NUXT_ADMIN_PASSWORD` | `admin123` | Password backoffice |
| `NUXT_SESSION_SECRET` | secret dev | Penanda tangan cookie admin |
| `NUXT_TELEGRAM_BOT_TOKEN` | kosong | Token bot Telegram |
| `NUXT_TELEGRAM_CHAT_ID` | kosong | Chat/grup tujuan notifikasi |

Nilai default hanya untuk development. Di build production, backoffice
menolak login (HTTP 503) sampai `NUXT_ADMIN_PASSWORD` dan
`NUXT_SESSION_SECRET` diisi dengan nilai kuat, jadi deployment tidak akan
pernah memakai password demo secara tidak sengaja.

Tanpa token/chat id, notifikasi Telegram dilewati tanpa error.

### Menyiapkan bot Telegram

1. Buat bot lewat [@BotFather](https://t.me/BotFather) → `/newbot` → salin token.
2. Kirim satu pesan ke bot/grup, lalu ambil chat id (mis. lewat
   `https://api.telegram.org/bot<TOKEN>/getUpdates`).
3. Isi `NUXT_TELEGRAM_BOT_TOKEN` dan `NUXT_TELEGRAM_CHAT_ID`.

## Backoffice

Buka `/admin`, login dengan password admin (dev default `admin123`, production
memakai `NUXT_ADMIN_PASSWORD`).
`/admin` adalah dashboard ringkasan (pendapatan, keterisian 30 hari, tamu
berikutnya), `/admin/bookings` untuk mengelola reservasi, dan `/admin/villas`
untuk harga/kapasitas/status tampil villa serta galeri foto: menambah URL foto,
mengubah deskripsi, mengurutkan (foto pertama = cover), dan menghapus foto.

Foto contoh ada di `public/images/villas`. Admin bisa memakai path lokal
tersebut atau URL gambar eksternal. Upload file butuh storage (mis. R2) dan
belum disertakan.

## Database

- Schema: `server/database/schema.ts`
- Migrasi: `server/database/migrations` (dipakai juga oleh Wrangler D1)
- `npm run db:generate` untuk migrasi baru dari schema
- `npm run db:migrate:local` / `db:migrate:remote` untuk menerapkan

## Testing

```bash
npm test          # sekali jalan
npm run test:watch
```

Test difokuskan ke aturan penting: bentrok tanggal (double booking),
kedaluwarsa pembayaran 15 menit, dan format tanggal/timezone. Test D1 memakai
database lokal terisolasi, jadi data development tidak tersentuh.

## Deploy (Cloudflare)

Urutan yang disarankan (migrasi dan secret **sebelum** worker baru melayani
traffic):

```bash
# 1. Secret produksi (wajib untuk backoffice)
npx wrangler secret put NUXT_ADMIN_PASSWORD
npx wrangler secret put NUXT_SESSION_SECRET

# 2. Notifikasi Telegram (opsional)
npx wrangler secret put NUXT_TELEGRAM_BOT_TOKEN
npx wrangler secret put NUXT_TELEGRAM_CHAT_ID

# 3. Migrasi database D1 production
npm run db:migrate:remote

# 4. Build + deploy worker
npm run deploy
```

`NUXT_SESSION_SECRET` sebaiknya string acak panjang, misalnya hasil
`openssl rand -hex 32`. Jangan memakai `admin123` atau
`dev-only-secret-change-me` di production.

Kalau `wrangler d1 list` belum menunjukkan database `villa-booking-ai`, buat
dulu dengan `npx wrangler d1 create villa-booking-ai` lalu samakan
`database_id` di `wrangler.jsonc`.

Pembayaran di aplikasi ini **simulasi** — tidak ada payment gateway.

Setelah reservasi dibuat, tamu punya **15 menit** untuk menyelesaikan
pembayaran. Jika lewat, reservasi otomatis menjadi `expired` saat diakses dan
tanggal villa dilepas lagi untuk dipesan orang lain. Admin bisa memperpanjang
15 menit atau mengonfirmasi manual dari backoffice.
