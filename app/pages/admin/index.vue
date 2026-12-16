<script setup lang="ts">
import type { AdminDashboardResponse } from '#shared/types/api'

definePageMeta({ middleware: 'admin', layout: 'admin' })

const { data: dashboard, refresh } = await useFetch<AdminDashboardResponse>('/api/admin/dashboard')

const stats = computed(() => dashboard.value?.stats ?? { total: 0, pending: 0, confirmed: 0, revenue: 0 })
const months = computed(() => dashboard.value?.months ?? [])
const occupancy = computed(() => dashboard.value?.occupancy ?? { nights: 0, capacity: 0, percent: 0 })
const recent = computed(() => dashboard.value?.recent ?? [])
const maxMonth = computed(() => Math.max(1, ...months.value.map(month => month.total)))

const todayLabel = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'long',
  timeZone: VILLA_TIME_ZONE,
}).format(new Date())

async function refreshAll() {
  await refresh()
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
          <span class="panel-note">6 bulan terakhir</span>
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
