<script setup lang="ts">
definePageMeta({ layout: 'admin' })

const { data: bookings, refresh: refreshBookings } = await useFetch<any[]>('/api/admin/bookings')
const { data: villas, refresh: refreshVillas } = await useFetch<any[]>('/api/admin/villas')

const DAY_MS = 86_400_000
const today = todayISO()
const horizonEnd = addDaysISO(today, 30)

const stats = computed(() => {
  const list = bookings.value ?? []
  const confirmed = list.filter(booking => booking.status === 'confirmed')
  return {
    total: list.length,
    pending: list.filter(booking => booking.status === 'pending_payment').length,
    confirmed: confirmed.length,
    revenue: confirmed.reduce((sum, booking) => sum + Number(booking.totalPrice), 0),
  }
})

const months = computed(() => {
  // Bucket by the villa's calendar month (Bali), not the server's UTC month,
  // so a booking made late on the 31st lands in the right month.
  const nowParts = new Intl.DateTimeFormat('en-US', {
    timeZone: VILLA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date())
  const getPart = (type: string) => Number(nowParts.find(part => part.type === type)?.value)
  const year = getPart('year')
  const monthIndex = getPart('month') - 1

  const buckets: { key: string, label: string, total: number }[] = []
  for (let i = 5; i >= 0; i--) {
    const date = new Date(Date.UTC(year, monthIndex - i, 1))
    buckets.push({
      key: date.toISOString().slice(0, 7),
      label: new Intl.DateTimeFormat('id-ID', { month: 'short', timeZone: 'UTC' }).format(date),
      total: 0,
    })
  }
  for (const booking of bookings.value ?? []) {
    if (booking.status !== 'confirmed') continue
    const bucket = buckets.find(item => item.key === String(booking.checkIn).slice(0, 7))
    if (bucket) bucket.total += Number(booking.totalPrice)
  }
  return buckets
})
const maxMonth = computed(() => Math.max(1, ...months.value.map(month => month.total)))

function overlapNights(checkIn: string, checkOut: string): number {
  const start = Math.max(Date.parse(checkIn), Date.parse(today))
  const end = Math.min(Date.parse(checkOut), Date.parse(horizonEnd))
  return end > start ? Math.round((end - start) / DAY_MS) : 0
}

const occupancy = computed(() => {
  const active = (bookings.value ?? []).filter(booking => booking.status !== 'cancelled' && booking.status !== 'expired')
  const nights = active.reduce((sum, booking) => sum + overlapNights(booking.checkIn, booking.checkOut), 0)
  // FIX: only villas that are actually bookable count towards capacity; a
  // hidden villa in the admin list used to inflate the denominator.
  const bookableVillas = (villas.value ?? []).filter(villa => villa.active).length
  const capacity = (bookableVillas || 5) * 30
  return { nights, capacity, percent: Math.min(100, Math.round((nights / capacity) * 100)) }
})

const recent = computed(() => (bookings.value ?? []).slice(0, 6))

const todayLabel = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'long',
  timeZone: VILLA_TIME_ZONE,
}).format(new Date())

async function refreshAll() {
  await Promise.all([refreshBookings(), refreshVillas()])
}

useHead({ title: 'Dashboard · Villa Senja' })
</script>

<template>
  <div>
    <div class="dash-head">
      <div>
        <span class="eyebrow">Dashboard</span>
        <h1>Ringkasan hari ini</h1>
        <p class="muted" style="margin:0;">Reservasi, pendapatan, dan keterisian villa.</p>
      </div>
      <div class="dash-actions">
        <span class="dash-date">{{ todayLabel }} · {{ VILLA_TIME_LABEL }}</span>
        <button class="btn btn-outline btn-sm" type="button" @click="refreshAll">Muat ulang</button>
      </div>
    </div>

    <div v-if="stats.pending" class="alert alert-warning mb-2">
      {{ stats.pending }} reservasi menunggu pembayaran.
      <NuxtLink to="/admin/bookings"><u>Tinjau sekarang</u></NuxtLink>
    </div>

    <div class="stat-grid">
      <div class="stat">
        <span>Total reservasi</span>
        <strong>{{ stats.total }}</strong>
      </div>
      <div class="stat">
        <span>Menunggu bayar</span>
        <strong>{{ stats.pending }}</strong>
      </div>
      <div class="stat">
        <span>Terkonfirmasi</span>
        <strong>{{ stats.confirmed }}</strong>
      </div>
      <div class="stat">
        <span>Pendapatan</span>
        <strong style="font-size:1.45rem;">{{ formatIDR(stats.revenue) }}</strong>
      </div>
    </div>

    <div class="dash-grid">
      <section class="panel">
        <div class="panel-head">
          <h2>Pendapatan</h2>
          <!-- FIX: totals are grouped by check-in month, not payment month. -->
          <span class="panel-note">per bulan menginap · 6 bulan terakhir</span>
        </div>
        <div class="bar-chart">
          <div v-for="month in months" :key="month.key" class="bar-col">
            <div class="bar-value">{{ month.total ? formatIDR(month.total) : '—' }}</div>
            <div class="bar-track">
              <div class="bar-fill" :style="{ height: `${(month.total / maxMonth) * 100}%` }" />
            </div>
            <div class="bar-label">{{ month.label }}</div>
          </div>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>Keterisian 30 hari</h2>
          <span class="panel-note">{{ occupancy.percent }}%</span>
        </div>
        <div class="occupancy-big">
          <strong>{{ occupancy.percent }}<small>%</small></strong>
          <span class="muted">{{ occupancy.nights }} dari {{ occupancy.capacity }} malam terisi</span>
        </div>
        <div class="meter"><div class="meter-fill" :style="{ width: `${occupancy.percent}%` }" /></div>
        <p class="muted" style="margin:1rem 0 0; font-size:.8rem;">
          Dihitung dari reservasi aktif dan terkonfirmasi untuk 30 hari ke depan.
        </p>
      </section>
    </div>

    <section class="panel">
      <div class="panel-head">
        <h2>Reservasi terbaru</h2>
        <NuxtLink to="/admin/bookings" class="panel-link">Semua reservasi →</NuxtLink>
      </div>
      <div v-if="recent.length" class="recent-list">
        <div v-for="booking in recent" :key="booking.id" class="recent-row">
          <span class="code">{{ booking.code }}</span>
          <span class="recent-guest">
            <strong>{{ booking.guestName }}</strong>
            <span class="muted">{{ booking.villaName }}</span>
          </span>
          <span class="muted recent-date">{{ formatDateID(booking.checkIn) }}</span>
          <StatusBadge :status="booking.status" />
          <span class="recent-price">{{ formatIDR(booking.totalPrice) }}</span>
        </div>
      </div>
      <div v-else class="empty-state">Belum ada reservasi.</div>
    </section>
  </div>
</template>
