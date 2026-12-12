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
npm run db:migrate:local   # buat tabel + seed 5 villa di D1 lokal (environment dev)
npm run dev               # http://localhost:3000
```

`npm install` menjalankan `nuxt prepare` (postinstall). Butuh Node 20+.

## Environment

Tidak ada kredensial default di dalam kode. Backoffice dinonaktifkan
(HTTP 503) sampai variabel wajib di bawah diisi. Untuk lokal:

```bash
cp .env.example .env
openssl rand -hex 24   # password admin (min. 12 karakter)
npm run admin:hash -- 'password-yang-dipilih'   # -> NUXT_ADMIN_PASSWORD_HASH
openssl rand -hex 32   # -> NUXT_SESSION_SECRET (min. 32 karakter)
# lalu isi .env (file ini gitignored, jangan pernah di-commit)
```

| Variable | Wajib | Fungsi |
| --- | --- | --- |
| `NUXT_ADMIN_EMAIL` | ya | Email login backoffice |
| `NUXT_ADMIN_PASSWORD_HASH` | ya | Hash PBKDF2 password backoffice (`npm run admin:hash`), bukan password asli |
| `NUXT_SESSION_SECRET` | ya | Kunci tanda tangan JWT sesi admin (min. 32 karakter) |
| `NUXT_TELEGRAM_BOT_TOKEN` | tidak | Token bot Telegram |
| `NUXT_TELEGRAM_CHAT_ID` | tidak | Chat/grup tujuan notifikasi |
| `NUXT_ENCRYPTION_KEY` | tidak | Kunci AES-GCM 32+ karakter untuk `server/utils/crypto.ts` |

Nilai lama yang dulu tertulis di kode (`admin123456`,
`dev-only-secret-change-me`) sudah **dianggap bocor** dan ditolak secara
eksplisit: memakainya akan menonaktifkan backoffice, bukan menerimanya.

Tanpa token/chat id, notifikasi Telegram dilewati tanpa error.

### Rotasi kredensial & membatalkan semua sesi

Sesi admin adalah JWT (HS256) di cookie `auth_token` yang ditandatangani
`NUXT_SESSION_SECRET`, **terpisah dari password**. Mengganti secret membuat
semua token yang sedang aktif (di browser mana pun) langsung tidak valid dan
user dipaksa login ulang.
Tidak perlu build/deploy ulang: `wrangler secret put` langsung menerbitkan
versi Worker baru.

```bash
# Lokal: buat secret baru, tulis ke .env, lalu restart npm run dev
npm run session:rotate

# Production: secret baru langsung ke Cloudflare
node scripts/rotate-session-secret.mjs --print | npx wrangler secret put NUXT_SESSION_SECRET
```

Kalau password juga dicurigai bocor:

```bash
openssl rand -hex 24   # password baru
npm run admin:hash -- 'password-baru'   # simpan hasilnya sebagai NUXT_ADMIN_PASSWORD_HASH
npx wrangler secret put NUXT_ADMIN_EMAIL
npx wrangler secret put NUXT_ADMIN_PASSWORD_HASH
```

Browser yang masih menyimpan cookie lama akan otomatis dihapus cookienya oleh
server saat request berikutnya (respons 401 + `Set-Cookie` kedaluwarsa).
Sesi juga berakhir sendiri setelah 2 jam.

Riwayat git tetap menyimpan nilai lama. Setelah rotasi nilai lama tidak
berguna, tetapi kalau repo pernah publik sebaiknya bersihkan history
(`git filter-repo`) atau buat repo baru.

### Menyiapkan bot Telegram

1. Buat bot lewat [@BotFather](https://t.me/BotFather) → `/newbot` → salin token.
2. Kirim satu pesan ke bot/grup, lalu ambil chat id (mis. lewat
   `https://api.telegram.org/bot<TOKEN>/getUpdates`).
3. Isi `NUXT_TELEGRAM_BOT_TOKEN` dan `NUXT_TELEGRAM_CHAT_ID`.
4. Kalau token bot pernah bocor, `/revoke` di BotFather lalu simpan token baru.

## Backoffice

Buka `/admin`, login dengan `NUXT_ADMIN_EMAIL` + password admin yang
Anda set sendiri (tidak ada akun demo; server hanya menyimpan hash-nya).
`/admin` adalah dashboard ringkasan (pendapatan, keterisian 30 hari, tamu
berikutnya), `/admin/bookings` untuk mengelola reservasi, dan `/admin/villas`
untuk harga/kapasitas/status tampil villa serta galeri foto: menambah URL foto,
mengubah deskripsi, mengurutkan (foto pertama = cover), dan menghapus foto.

Foto contoh ada di `public/images/villas`. Admin bisa memakai path lokal
tersebut atau URL gambar eksternal. Upload file butuh storage (mis. R2) dan
belum disertakan.

### Keamanan backoffice & privasi tamu

- Sesi admin adalah JWT HS256 (`jose`) di cookie `httpOnly` `auth_token`,
  ditandatangani dengan `NUXT_SESSION_SECRET` (bukan password), dan
  kedaluwarsa setelah 2 jam. Ganti secret = semua sesi lama otomatis tidak valid
  (`npm run session:rotate`), dan cookie basi dihapus otomatis oleh server.
- Login dibatasi dua lapis: maksimal 5 percobaan per menit per IP (`rateLimit.ts`,
  Nitro `useStorage('cache')`, IP di-hash) dan 5 kegagalan per IP per 15 menit
  (D1 `login_attempts`). Keduanya membalas HTTP 429. IP disimpan sebagai hash
  bergaram, bukan alamat aslinya.
- Request admin yang mengubah data (POST/PATCH/DELETE) menolak `Origin`/`Referer`
  lintas situs (proteksi CSRF).
- Seluruh `/api/admin/**` ditolak dengan **401 Unauthorized** jika belum login
  atau cookie tidak valid/kedaluwarsa (**403** untuk request lintas situs), dan
  halaman `/admin/**` diarahkan ke `/admin/login` tanpa sesi valid.
- Endpoint publik reservasi (yang hanya butuh kode) menyamarkan email/telepon
  tamu dan tidak mengembalikan catatan bebas; kode booking tamu lain juga tidak
  pernah dibocorkan lewat cek ketersediaan.
- Halaman/admin API mengirim `Cache-Control: no-store`, `X-Robots-Tag: noindex`
  dan `Referrer-Policy: no-referrer`, serta `X-Frame-Options: DENY` untuk admin.

## Database

- Schema: `server/database/schema.ts`
- Migrasi: `server/database/migrations` (dipakai juga oleh Wrangler D1)
- `npm run db:generate` untuk migrasi baru dari schema
- `npm run db:migrate:local` / `db:migrate:remote` untuk menerapkan

### Anti double-booking (atomik di level database)

D1 tidak punya transaksi interaktif, jadi pengecekan ketersediaan dan
penyimpanan booking **tidak** boleh jadi dua langkah terpisah (itu membuka race
condition: dua tamu sama-sama melihat tanggal kosong, lalu dua-duanya tersimpan).

Solusinya trigger di `10002_booking_overlap_guard.sql`:

- `BEFORE INSERT` dan `BEFORE UPDATE` pada tabel `bookings` memeriksa overlap di
  dalam statement yang sama. Kalau bentrok, SQLite `RAISE(ABORT, 'booking_overlap')`
  dan **tidak ada satu baris pun** yang ditulis.
- D1 mengeksekusi write secara serial, jadi dari dua request yang datang
  bersamaan hanya satu yang bisa lolos — sisanya otomatis gagal.
- Aturannya sama dengan tampilan ketersediaan: `check_in < other.check_out AND
  check_out > other.check_in`, mengabaikan `cancelled`/`expired` dan booking
  `pending_payment` yang sudah lewat 15 menit. Booking back-to-back
  (check-out = check-in berikutnya) tetap boleh.
- Berlaku juga untuk aksi admin (mis. mengaktifkan kembali booking yang
  tanggalnya sudah diambil orang lain) dan untuk `INSERT` mentah lewat SQL.
- Trigger juga menolak rentang terbalik (`check_out <= check_in`) untuk booking
  yang masih memegang tanggal (`booking_invalid_range`).

Aplikasi tetap melakukan pre-check supaya pesan errornya ramah (menyertakan
tanggal yang bentrok), lalu menerjemahkan penolakan trigger menjadi **HTTP 409**
(`booking_overlap`) atau **400** (`booking_invalid_range`) melalui
`bookingWriteFailure()`. Reservasi yang berhasil dibuat dijawab dengan
**201 Created** + `{ "code": "VB-XXXXXX" }`. Migrasi `10002` sengaja diberi nomor setelah `10001`
agar backfill data lama tidak diblokir oleh constraint baru — **jalankan
`npm run db:migrate:remote` sebelum deploy**, kalau tidak trigger belum ada di
production.

## Testing

```bash
npm test          # sekali jalan
npm run test:watch
```

Test difokuskan ke aturan penting: bentrok tanggal (double booking), atomicity
(8 request simultan → tepat 1 yang tersimpan), siklus `cancelled`/`expired`
(tanggal dilepas, retry lama ditolak, pay vs cancel yang berbarengan tetap
konsisten), kedaluwarsa pembayaran 15 menit, dan format tanggal/timezone. Test
D1 memakai database lokal terisolasi, jadi data development tidak tersentuh;
migrasi (termasuk trigger) diterapkan dengan loader yang memahami blok
`BEGIN … END`.

### Bukti race condition lewat HTTP nyata

Dengan dev server berjalan (`npm run dev`), jalankan:

```bash
npm run test:concurrent                # 1 round
npm run test:concurrent -- --rounds 5  # ulangi 5x dengan tanggal berbeda
```

Script (`scripts/test-concurrent-booking.mjs`) memilih villa + tanggal yang
masih kosong, menembakkan **dua** `POST /api/bookings` untuk villa dan tanggal
yang sama pada saat bersamaan, lalu:

- mengharuskan tepat satu respons `201 Created` dan satu `409 Conflict`;
- memastikan respons 409 tidak membocorkan kode booking tamu lain;
- membaca D1 langsung untuk memastikan hanya **1 baris** tersimpan, dan baris
  itu milik request yang menang;
- menghapus data uji di akhir (bisa diulang kapan saja).

Contoh keluaran:

```
Round 1: villa #1 Villa Kamboja, 2027-01-26 -> 2027-01-28
  Tamu A -> HTTP 201 kode VB-6UE2TN
  Tamu B -> HTTP 409 "Tanggal yang dipilih baru saja dibooking orang lain..."
  D1 mengembalikan 1 baris untuk tanggal itu:
    - VB-6UE2TN | Tamu A | pending_payment | 2027-01-26 -> 2027-01-28
```

## Deploy (Cloudflare)

### Isolasi environment: dev / staging / production

`wrangler.jsonc` memakai blok `env` sehingga setiap environment punya Worker
dan database D1 sendiri. Blok paling atas = **production** (default
`wrangler deploy`), sedangkan dev/staging dipilih dengan `--env`.

| Environment | Worker | Database D1 | Deploy |
| --- | --- | --- | --- |
| development | `villa-booking-with-ai-dev` | `villa-booking-dev` | `npm run deploy:dev` |
| staging | `villa-booking-with-ai-staging` | `villa-booking-preview` | `npm run deploy:staging` |
| production | `villa-booking-with-ai` | `villa-booking-ai` | `npm run deploy` |

Aturan penting: **jangan pernah menyalin `database_id` antar blok**. Dua
hostname yang menampilkan Villa Senja tapi berbagi satu database berarti uji
coba di dev bisa mengubah data production. `npm run check:env` (otomatis jalan
sebelum setiap deploy) menolak konfigurasi yang memakai database, Worker, atau
`database_id` yang sama di dua environment.

`npm run dev` memakai emulasi lokal dengan binding environment `dev`
(`nitro.cloudflare.dev.environment` di `nuxt.config.ts`), dan databasenya
disimpan lokal di `.wrangler/state` — tidak pernah menyentuh D1 remote.

### Identitas deployment: `GET /health`

Saat debugging ("hostname ini sebenarnya nyambung ke database mana?"), buka:

```bash
curl -s https://<hostname>/health | jq
```

```json
{
  "ok": true,
  "message": "Halo, saya Worker villa-booking-dev (dev), versi commit git 38fb1fe, dan saya sedang terhubung ke Database D1 bernama villa-booking-dev.",
  "worker": "villa-booking-dev",
  "environment": "dev",
  "commit": "38fb1fe",
  "database": "villa-booking-dev"
}
```

- `worker`, `environment`, `database` dibaca dari `vars` di `wrangler.jsonc`
  saat runtime (bukan string hardcode di kode). `npm run check:env` menolak
  deploy kalau `vars.WORKER_NAME` / `vars.D1_DATABASE_NAME` tidak sama dengan
  Worker dan database yang benar-benar di-bind.
- `commit` di-embed saat build dari `git rev-parse --short HEAD`; akhiran
  `-dirty` berarti ada perubahan yang belum di-commit saat build.
- Endpoint ini sengaja publik dan hanya berisi identitas deployment — tidak ada
  data tamu, kredensial, atau isi database.

Migrasi per environment:

```bash
npm run db:migrate:local            # D1 lokal (dev)
npm run db:migrate:local:staging    # D1 lokal (staging)
npm run db:migrate:remote:dev       # D1 remote dev
npm run db:migrate:remote:staging   # D1 remote staging
npm run db:migrate:remote           # D1 remote production
```

Secret juga per environment (jangan pakai secret production di dev):

```bash
npx wrangler secret put NUXT_SESSION_SECRET --env dev
npx wrangler secret put NUXT_SESSION_SECRET --env staging
```

Urutan deploy yang disarankan (migrasi dan secret **sebelum** worker baru
melayani traffic):

```bash
# 1. Secret production (wajib untuk backoffice)
npx wrangler secret put NUXT_ADMIN_EMAIL
npx wrangler secret put NUXT_ADMIN_PASSWORD_HASH
npx wrangler secret put NUXT_SESSION_SECRET

# 2. Notifikasi Telegram (opsional)
npx wrangler secret put NUXT_TELEGRAM_BOT_TOKEN
npx wrangler secret put NUXT_TELEGRAM_CHAT_ID

# 3. Migrasi database D1 production
npm run db:migrate:remote

# 4. Build + deploy worker (check:env jalan otomatis)
npm run deploy
```

`NUXT_SESSION_SECRET` sebaiknya string acak panjang, misalnya hasil
`openssl rand -hex 32`. Jangan memakai nilai lama `admin123456` atau
`dev-only-secret-change-me` — keduanya ditolak oleh aplikasi.

Kalau `wrangler d1 list` belum menunjukkan database `villa-booking-ai` (atau
`villa-booking-dev` / `villa-booking-preview`), buat dulu dengan
`npx wrangler d1 create <nama>` lalu samakan `database_id` di blok
`wrangler.jsonc` yang sesuai: blok paling atas untuk production, `env.dev` dan
`env.staging` untuk environment lainnya. Jangan memakai database yang sama
untuk dua environment.

Pembayaran di aplikasi ini **simulasi** — tidak ada payment gateway.

Setelah reservasi dibuat, tamu punya **15 menit** untuk menyelesaikan
pembayaran. Jika lewat, reservasi otomatis menjadi `expired` saat diakses dan
tanggal villa dilepas lagi untuk dipesan orang lain. Admin bisa memperpanjang
15 menit atau mengonfirmasi manual dari backoffice.

Reservasi berstatus `cancelled` atau `expired` **tidak lagi memegang tanggal**,
jadi tamu lain bisa langsung memesan slot yang sama. Sebaliknya, request lama
yang mencoba membayar/mengonfirmasi reservasi yang sudah `cancelled`/`expired`
ditolak dan tidak mengubah apa pun: `POST /api/bookings/:code/pay` membalas
**400** (dibatalkan) atau **410** (kedaluwarsa). Kedua endpoint (`pay` dan
`cancel`) memakai conditional write `WHERE id = ? AND status = 'pending_payment'`,
jadi kalau pembayaran dan pembatalan datang bersamaan, hanya satu yang menang —
baris tidak pernah bisa berakhir `confirmed` di atas reservasi yang sudah
dibatalkan. Kalau tanggalnya sudah diambil tamu lain, trigger database juga
menolak dengan **409**.
