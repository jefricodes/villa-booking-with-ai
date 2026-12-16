<script setup lang="ts">
import type { AdminBookingsResponse } from '#shared/types/api'
import type { BookingStatus } from '#shared/utils/booking'

definePageMeta({ middleware: 'admin', layout: 'admin' })

const state = reactive({
  status: 'all' as 'all' | BookingStatus,
  search: '',
  page: 1,
})
const searchInput = ref('')
const busyId = ref<number | null>(null)
const actionError = ref('')
let searchTimer: ReturnType<typeof setTimeout> | undefined

watch(searchInput, (value) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    state.search = value.trim()
    state.page = 1
  }, 300)
})
watch(() => state.status, () => { state.page = 1 })
onBeforeUnmount(() => clearTimeout(searchTimer))

const requestFetch = useRequestFetch()
const { data, refresh, pending } = await useAsyncData('admin-bookings', () => requestFetch<AdminBookingsResponse>('/api/admin/bookings', {
  query: {
    status: state.status === 'all' ? undefined : state.status,
    search: state.search || undefined,
    page: state.page,
  },
}))
watch([() => state.status, () => state.search, () => state.page], () => {
  refresh()
})

const bookings = computed(() => data.value?.items ?? [])
const total = computed(() => data.value?.total ?? 0)
const limit = computed(() => data.value?.limit ?? 25)
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / limit.value)))
const stats = computed(() => data.value?.stats ?? { total: 0, pending: 0, confirmed: 0, revenue: 0 })

const filters: Array<{ value: 'all' | BookingStatus, label: string }> = [
  { value: 'all', label: 'Semua' },
  { value: 'pending_payment', label: 'Menunggu bayar' },
  { value: 'confirmed', label: 'Terkonfirmasi' },
  { value: 'cancelled', label: 'Dibatalkan' },
  { value: 'expired', label: 'Kedaluwarsa' },
]

async function updateStatus(id: number, status: BookingStatus) {
  actionError.value = ''
  busyId.value = id
  try {
    await $fetch(`/api/admin/bookings/${id}`, { method: 'PATCH', body: { status } })
    await refresh()
  }
  catch (err: unknown) {
    actionError.value = apiErrorMessage(err, 'Gagal memperbarui reservasi.')
  }
  finally {
    busyId.value = null
  }
}

useHead({ title: 'Backoffice · Reservasi' })
</script>

<template>
  <div>
    <div class="spread mb-2">
      <div>
        <h1 style="font-size: 2rem;">Reservasi</h1>
        <p class="muted">Pantau pemesanan, konfirmasi pembayaran, atau batalkan reservasi.</p>
      </div>
      <button class="btn btn-outline btn-sm" :disabled="pending" @click="refresh()">Muat ulang</button>
    </div>

    <div class="stat-grid">
      <div class="stat"><span>Total reservasi</span><strong>{{ stats.total }}</strong></div>
      <div class="stat"><span>Menunggu bayar</span><strong>{{ stats.pending }}</strong></div>
      <div class="stat"><span>Terkonfirmasi</span><strong>{{ stats.confirmed }}</strong></div>
      <div class="stat"><span>Pendapatan</span><strong style="font-size:1.25rem;">{{ formatIDR(stats.revenue) }}</strong></div>
    </div>

    <div class="toolbar">
      <button
        v-for="filter in filters"
        :key="filter.value"
        class="btn btn-sm"
        :class="state.status === filter.value ? '' : 'btn-outline'"
        @click="state.status = filter.value"
      >
        {{ filter.label }}
      </button>
      <input v-model="searchInput" class="input" placeholder="Cari kode, nama, villa…" aria-label="Cari reservasi">
    </div>

    <div v-if="actionError" class="alert alert-error mb-2">{{ actionError }}</div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Kode</th>
            <th>Tamu</th>
            <th>Villa</th>
            <th>Menginap</th>
            <th>Total</th>
            <th>Status</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="booking in bookings" :key="booking.id">
            <td>
              <div class="code">{{ booking.code }}</div>
              <div class="muted" style="font-size:.75rem;">{{ formatDateTimeVilla(booking.createdAt) }}</div>
            </td>
            <td>
              <strong>{{ booking.guestName }}</strong>
              <div class="muted" style="font-size:.78rem;">{{ booking.guests }} tamu · {{ booking.guestPhone }}</div>
              <div class="muted" style="font-size:.78rem;">{{ booking.guestEmail }}</div>
            </td>
            <td>{{ booking.villaName }}</td>
            <td>
              {{ booking.checkIn }} → {{ booking.checkOut }}
              <div class="muted" style="font-size:.78rem;">{{ booking.nights }} malam</div>
            </td>
            <td>{{ formatIDR(booking.totalPrice) }}</td>
            <td><StatusBadge :status="booking.status" /></td>
            <td>
              <div class="table-actions">
                <button
                  v-if="booking.status !== 'confirmed' && booking.status !== 'cancelled'"
                  class="btn btn-sm"
                  :disabled="busyId === booking.id"
                  @click="updateStatus(booking.id, 'confirmed')"
                >
                  Konfirmasi
                </button>
                <button
                  v-if="booking.status === 'pending_payment' || booking.status === 'confirmed'"
                  class="btn btn-sm btn-danger"
                  :disabled="busyId === booking.id"
                  @click="updateStatus(booking.id, 'cancelled')"
                >
                  Batalkan
                </button>
                <button
                  v-if="booking.status === 'cancelled' || booking.status === 'expired'"
                  class="btn btn-sm btn-outline"
                  :disabled="busyId === booking.id"
                  @click="updateStatus(booking.id, 'pending_payment')"
                >
                  {{ booking.status === 'expired' ? 'Perpanjang 15 mnt' : 'Buka lagi' }}
                </button>
              </div>
            </td>
          </tr>
          <tr v-if="!bookings.length">
            <td colspan="7" class="empty-state">Belum ada reservasi yang cocok.</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="total > 0" class="toolbar" style="margin-top:1rem; justify-content:space-between;">
      <span class="muted">{{ total }} reservasi · Halaman {{ state.page }} dari {{ totalPages }}</span>
      <div class="row" style="gap:.5rem;">
        <button
          class="btn btn-sm btn-outline"
          type="button"
          :disabled="state.page <= 1 || pending"
          @click="state.page--"
        >
          Sebelumnya
        </button>
        <button
          class="btn btn-sm btn-outline"
          type="button"
          :disabled="state.page >= totalPages || pending"
          @click="state.page++"
        >
          Berikutnya
        </button>
      </div>
    </div>
  </div>
</template>
