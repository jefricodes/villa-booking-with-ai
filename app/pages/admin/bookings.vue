<script setup lang="ts">
definePageMeta({ middleware: 'admin', layout: 'admin' })

const { data: bookings, refresh, pending } = await useFetch<any[]>('/api/admin/bookings')

const statusFilter = ref('all')
const search = ref('')
const busyId = ref<number | null>(null)
const actionError = ref('')

const filtered = computed(() => {
  const term = search.value.trim().toLowerCase()
  return (bookings.value ?? []).filter((booking) => {
    if (statusFilter.value !== 'all' && booking.status !== statusFilter.value) return false
    if (!term) return true
    return [booking.code, booking.guestName, booking.villaName, booking.guestEmail]
      .some(value => String(value ?? '').toLowerCase().includes(term))
  })
})

const stats = computed(() => {
  const list = bookings.value ?? []
  return {
    total: list.length,
    pending: list.filter(b => b.status === 'pending_payment').length,
    confirmed: list.filter(b => b.status === 'confirmed').length,
    revenue: list.filter(b => b.status === 'confirmed').reduce((sum, b) => sum + Number(b.totalPrice), 0),
  }
})

const filters = [
  { value: 'all', label: 'Semua' },
  { value: 'pending_payment', label: 'Menunggu bayar' },
  { value: 'confirmed', label: 'Terkonfirmasi' },
  { value: 'cancelled', label: 'Dibatalkan' },
  { value: 'expired', label: 'Kedaluwarsa' },
]

async function updateStatus(id: number, status: string) {
  actionError.value = ''
  busyId.value = id
  try {
    await $fetch(`/api/admin/bookings/${id}`, { method: 'PATCH', body: { status } })
    await refresh()
  }
  catch (err: any) {
    actionError.value = err?.data?.statusMessage || 'Gagal memperbarui reservasi.'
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
        :class="statusFilter === filter.value ? '' : 'btn-outline'"
        @click="statusFilter = filter.value"
      >
        {{ filter.label }}
      </button>
      <input v-model="search" class="input" placeholder="Cari kode, nama, villa…" aria-label="Cari reservasi">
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
          <tr v-for="booking in filtered" :key="booking.id">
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
          <tr v-if="!filtered.length">
            <td colspan="7" class="empty-state">Belum ada reservasi yang cocok.</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
