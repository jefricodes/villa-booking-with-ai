<script setup lang="ts">
import type { PublicBooking } from '#shared/types/api'
import { PAYMENT_WINDOW_SECONDS } from '#shared/utils/booking'

const route = useRoute()
const code = computed(() => String(route.params.code).toUpperCase())

const { data: booking, error, refresh } = await useFetch<PublicBooking>(() => `/api/bookings/${code.value}`)

const method = ref('transfer')
const paying = ref(false)
const cancelling = ref(false)
const actionError = ref('')
const copied = ref(false)

async function copyCode() {
  const value = booking.value?.code
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
  }
  catch {
    // Fallback for browsers without the Clipboard API (e.g. non-HTTPS contexts).
    const field = document.createElement('textarea')
    field.value = value
    field.setAttribute('readonly', '')
    field.style.position = 'fixed'
    field.style.opacity = '0'
    document.body.appendChild(field)
    field.select()
    document.execCommand('copy')
    field.remove()
  }
  copied.value = true
  setTimeout(() => { copied.value = false }, 2000)
}

const mounted = ref(false)
const remainingSeconds = ref(0)
const timeUp = ref(false)
let timer: ReturnType<typeof setInterval> | undefined
let expiredHandled = false

function stopTimer() {
  clearInterval(timer)
  timer = undefined
}

function startTimer() {
  stopTimer()
  timer = setInterval(syncRemaining, 1000)
}

function syncRemaining() {
  const status = booking.value?.status
  if (status !== 'pending_payment') {
    stopTimer()
    timeUp.value = false
    return
  }

  const expiresAt = booking.value?.paymentExpiresAt
  if (!expiresAt) {
    remainingSeconds.value = PAYMENT_WINDOW_SECONDS
    return
  }

  remainingSeconds.value = Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000))
  if (remainingSeconds.value <= 0) {
    timeUp.value = true
    stopTimer()
    if (!expiredHandled) {
      expiredHandled = true
      refresh()
    }
  }
  else {
    // A new deadline (e.g. the admin extended it) reactivates the countdown,
    // including auto-refresh if it expires a second time.
    timeUp.value = false
    expiredHandled = false
  }
}

onMounted(() => {
  mounted.value = true
  syncRemaining()
  if (booking.value?.status === 'pending_payment') startTimer()
})

onBeforeUnmount(stopTimer)

watch(() => booking.value?.status, (status) => {
  if (!import.meta.client || !status) return
  if (status === 'pending_payment') {
    syncRemaining()
    if (!timer) startTimer()
  }
  else {
    stopTimer()
  }
})

const countdownLabel = computed(() => {
  const total = remainingSeconds.value
  const minutes = String(Math.floor(total / 60)).padStart(2, '0')
  const seconds = String(total % 60).padStart(2, '0')
  return `${minutes}:${seconds}`
})
const timerUrgent = computed(() => remainingSeconds.value > 0 && remainingSeconds.value <= 120)
const timerProgress = computed(() => Math.max(0, Math.min(100, (remainingSeconds.value / PAYMENT_WINDOW_SECONDS) * 100)))

function isGoneError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  if ('statusCode' in err && err.statusCode === 410) return true
  return 'data' in err && !!err.data && typeof err.data === 'object' && 'statusCode' in err.data && err.data.statusCode === 410
}

async function pay() {
  if (timeUp.value) return
  actionError.value = ''
  paying.value = true
  try {
    await new Promise(resolve => setTimeout(resolve, 700))
    await $fetch<PublicBooking>(`/api/bookings/${code.value}/pay`, { method: 'POST' })
    await refresh()
  }
  catch (err: unknown) {
    actionError.value = apiErrorMessage(err, 'Terjadi kesalahan.')
    if (isGoneError(err)) {
      await refresh()
    }
  }
  finally {
    paying.value = false
  }
}

async function cancel() {
  if (!confirm('Batalkan reservasi ini? Tanggal akan dilepas kembali.')) return
  actionError.value = ''
  cancelling.value = true
  try {
    await $fetch<PublicBooking>(`/api/bookings/${code.value}/cancel`, { method: 'POST' })
    await refresh()
  }
  catch (err: unknown) {
    actionError.value = apiErrorMessage(err, 'Terjadi kesalahan.')
  }
  finally {
    cancelling.value = false
  }
}

useHead(() => ({ title: booking.value ? `Reservasi ${booking.value.code} · Villa Senja` : 'Reservasi · Villa Senja' }))
</script>

<template>
  <div class="container">
    <div v-if="error || !booking" class="card mt-3">
      <h2>Reservasi tidak ditemukan</h2>
      <p class="muted">Periksa kembali kode reservasi kamu.</p>
      <NuxtLink to="/cek-reservasi" class="btn">Cek kode lain</NuxtLink>
    </div>

    <div v-else class="booking-layout">
      <div>
        <span class="eyebrow" style="color: var(--accent-dark);">Detail reservasi</span>
        <div class="spread">
          <div class="row" style="gap:.8rem;">
            <h1 style="margin-bottom:.1rem;">{{ booking.code }}</h1>
            <button class="btn btn-sm btn-outline" type="button" @click="copyCode">
              {{ copied ? 'Tersalin' : 'Salin kode' }}
            </button>
          </div>
          <StatusBadge :status="booking.status" />
        </div>
        <p class="muted">Dibuat {{ formatDateTimeVilla(booking.createdAt) }} · {{ booking.villa.name }}</p>

        <div class="card mt-3">
          <div class="spec-list">
            <div class="spec"><span>Villa</span><strong>{{ booking.villa.name }}</strong></div>
            <div class="spec"><span>Check-in</span><strong>{{ formatDateID(booking.checkIn) }}</strong></div>
            <div class="spec"><span>Check-out</span><strong>{{ formatDateID(booking.checkOut) }}</strong></div>
            <div class="spec"><span>Durasi</span><strong>{{ booking.nights }} malam</strong></div>
            <div class="spec"><span>Tamu</span><strong>{{ booking.guestName }} · {{ booking.guests }} orang</strong></div>
            <div class="spec"><span>Email</span><strong>{{ booking.guestEmail }}</strong></div>
            <div class="spec"><span>Telepon</span><strong>{{ booking.guestPhone }}</strong></div>
          </div>

          <div class="summary-box">
            <div class="summary-line">
              <span>{{ formatIDR(booking.villa.pricePerNight) }} × {{ booking.nights }} malam</span>
              <span>{{ formatIDR(booking.totalPrice) }}</span>
            </div>
            <div class="summary-line total">
              <span>Total</span>
              <span>{{ formatIDR(booking.totalPrice) }}</span>
            </div>
          </div>
        </div>
      </div>

      <aside class="card">
        <template v-if="booking.status === 'pending_payment'">
          <h3>Pembayaran</h3>
          <p class="muted" style="font-size:.9rem;">Pilih metode, lalu selesaikan pembayaran simulasi.</p>

          <div class="pay-timer" :class="{ urgent: timerUrgent }">
            <div class="spread" style="align-items:center;">
              <span>Sisa waktu pembayaran</span>
              <strong>{{ mounted ? countdownLabel : '15:00' }}</strong>
            </div>
            <div class="pay-timer-bar">
              <div :style="{ width: `${mounted ? timerProgress : 100}%` }" />
            </div>
          </div>

          <div v-if="timeUp" class="alert alert-warning mb-2">
            Waktu pembayaran habis. Villa akan dilepas dan bisa dipesan orang lain.
          </div>

          <div class="payment-methods">
            <label class="payment-option"><input v-model="method" type="radio" value="transfer"> Transfer bank</label>
            <label class="payment-option"><input v-model="method" type="radio" value="card"> Kartu kredit</label>
            <label class="payment-option"><input v-model="method" type="radio" value="ewallet"> E-wallet</label>
          </div>

          <div class="alert alert-info mb-2">
            Mode demo: pembayaran tidak diproses oleh gateway nyata.
          </div>

          <div v-if="actionError" class="alert alert-error mb-2">{{ actionError }}</div>

          <button class="btn btn-block" :disabled="paying || timeUp" @click="pay">
            {{ paying ? 'Memproses pembayaran…' : `Bayar ${formatIDR(booking.totalPrice)}` }}
          </button>
          <button v-if="!timeUp" class="btn btn-block btn-outline mt-2" :disabled="cancelling" @click="cancel">
            {{ cancelling ? 'Membatalkan…' : 'Batalkan reservasi' }}
          </button>
        </template>

        <template v-else-if="booking.status === 'confirmed'">
          <div class="alert alert-success">
            <strong>Pembayaran berhasil.</strong><br>
            Reservasi kamu sudah terkonfirmasi. Sampai jumpa di Villa Senja!
          </div>
          <p v-if="booking.paidAt" class="muted" style="font-size:.85rem;">Dibayar pada {{ formatDateTimeVilla(booking.paidAt) }}</p>
          <NuxtLink to="/villas" class="btn btn-outline btn-block mt-2">Pesan villa lain</NuxtLink>
        </template>

        <template v-else-if="booking.status === 'expired'">
          <div class="alert alert-warning">
            <strong>Waktu pembayaran habis.</strong><br>
            Villa sudah dilepas dan bisa dipesan orang lain.
          </div>
          <NuxtLink :to="`/villas/${booking.villa.slug}`" class="btn btn-block mt-2">Pesan villa ini lagi</NuxtLink>
          <NuxtLink to="/villas" class="btn btn-outline btn-block mt-2">Lihat villa lain</NuxtLink>
        </template>

        <template v-else>
          <div class="alert alert-error">Reservasi ini sudah dibatalkan. Tanggal sudah dilepas.</div>
          <NuxtLink to="/villas" class="btn btn-block mt-2">Cari villa lain</NuxtLink>
        </template>
      </aside>
    </div>
  </div>
</template>
