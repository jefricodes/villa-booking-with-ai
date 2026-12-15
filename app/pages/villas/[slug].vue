<script setup lang="ts">
interface VillaImage {
  id: number
  url: string
  alt: string
  sortOrder: number
}

interface PublicVilla {
  id: number
  slug: string
  name: string
  tagline: string
  description: string
  pricePerNight: number
  capacity: number
  bedrooms: number
  images: VillaImage[]
  bookedRanges: Array<{ checkIn: string, checkOut: string }>
}

const route = useRoute()
const slug = computed(() => String(route.params.slug))

const { data: villa, error: villaError } = await useFetch<PublicVilla>(() => `/api/villas/${slug.value}`)

const form = reactive({
  checkIn: '',
  checkOut: '',
  guests: 1,
  guestName: '',
  guestEmail: '',
  guestPhone: '',
  notes: '',
})

// FIX: keep the minimum date fresh if the page stays open past midnight.
const today = ref(todayISO())
onMounted(() => { today.value = todayISO() })
const minCheckOut = computed(() => form.checkIn ? addDaysISO(form.checkIn, 1) : addDaysISO(today.value, 1))
const nights = computed(() => form.checkIn && form.checkOut ? nightsBetween(form.checkIn, form.checkOut) : 0)
const estimate = computed(() => nights.value > 0 && villa.value ? nights.value * villa.value.pricePerNight : 0)

const activeImage = ref(0)
const mainImage = computed(() => villa.value?.images?.[activeImage.value] ?? villa.value?.images?.[0])
const imageFailed = ref(false)
watch(() => mainImage.value?.url, () => { imageFailed.value = false })

const availability = ref<{ available: boolean | null, conflict: any } | null>(null)
const checking = ref(false)
const availabilityError = ref('')
const submitting = ref(false)
const submitError = ref('')
let checkTimer: ReturnType<typeof setTimeout> | undefined
let checkSequence = 0

function errorMessage(err: any): string {
  const issue = err?.data?.data?.issues?.[0]
  return issue?.message
    || err?.data?.statusMessage
    || err?.data?.message
    || err?.statusMessage
    || err?.message
    || 'Terjadi kesalahan, coba lagi.'
}

async function checkAvailability() {
  // Ignore responses from older date selections that resolve late.
  const sequence = ++checkSequence
  availabilityError.value = ''
  if (!villa.value || !form.checkIn || !form.checkOut || nights.value < 1) {
    availability.value = null
    return
  }
  checking.value = true
  try {
    const result = await $fetch<any>(`/api/villas/${villa.value.id}/availability`, {
      query: { checkIn: form.checkIn, checkOut: form.checkOut },
    })
    if (sequence !== checkSequence) return
    availability.value = result
  }
  catch (err: any) {
    if (sequence !== checkSequence) return
    availability.value = null
    availabilityError.value = errorMessage(err)
  }
  finally {
    if (sequence === checkSequence) checking.value = false
  }
}

watch([() => form.checkIn, () => form.checkOut], () => {
  availability.value = null
  clearTimeout(checkTimer)
  checkTimer = setTimeout(checkAvailability, 350)
})

onBeforeUnmount(() => clearTimeout(checkTimer))

async function submit() {
  submitError.value = ''
  if (!villa.value) return
  if (!form.checkIn || !form.checkOut) {
    submitError.value = 'Isi tanggal check-in dan check-out.'
    return
  }
  if (nights.value < 1) {
    submitError.value = 'Tanggal check-out harus setelah check-in.'
    return
  }
  if (availability.value && availability.value.available === false) {
    submitError.value = 'Tanggal tersebut sudah terisi. Pilih tanggal lain.'
    return
  }
  submitting.value = true
  try {
    const booking = await $fetch<any>('/api/bookings', {
      method: 'POST',
      body: {
        villaId: villa.value.id,
        checkIn: form.checkIn,
        checkOut: form.checkOut,
        guests: form.guests,
        guestName: form.guestName,
        guestEmail: form.guestEmail,
        guestPhone: form.guestPhone,
        notes: form.notes,
      },
    })
    await navigateTo(`/bookings/${booking.code}`)
  }
  catch (err: any) {
    submitError.value = errorMessage(err)
  }
  finally {
    submitting.value = false
  }
}

useHead(() => ({ title: villa.value ? `${villa.value.name} · Villa Senja` : 'Villa · Villa Senja' }))
</script>

<template>
  <div class="section">
    <div class="container">
      <div v-if="villaError || !villa" class="card">
        <h2>Villa tidak ditemukan</h2>
        <p class="muted">Unit villa yang kamu cari tidak tersedia.</p>
        <NuxtLink to="/villas" class="btn">Kembali ke daftar villa</NuxtLink>
      </div>

      <template v-else>
        <div class="detail-top">
          <span class="eyebrow">Villa {{ String(villa.id).padStart(2, '0') }} · Ubud, Bali</span>
          <div class="spread">
            <div>
              <h1>{{ villa.name }}</h1>
              <p class="lede" style="margin-bottom:0;">{{ villa.tagline }}</p>
            </div>
            <div class="price" style="font-size:1.3rem;">
              {{ formatIDR(villa.pricePerNight) }} <small>/ malam</small>
            </div>
          </div>
        </div>

        <div class="detail-grid">
          <div>
            <div class="gallery-main">
              <img
                v-if="mainImage && !imageFailed"
                :src="mainImage.url"
                :alt="mainImage.alt || villa.name"
                @error="imageFailed = true"
              >
              <div v-else class="gallery-main-fallback">{{ villa.name }}</div>
            </div>
            <div v-if="villa.images?.length > 1" class="gallery-thumbs">
              <button
                v-for="(image, index) in villa.images"
                :key="image.id"
                class="gallery-thumb"
                :class="{ active: activeImage === index }"
                type="button"
                :aria-label="`Lihat foto ${index + 1}`"
                @click="activeImage = index"
              >
                <img :src="image.url" :alt="image.alt || `${villa.name} ${index + 1}`">
              </button>
            </div>

            <p class="mt-3">{{ villa.description }}</p>

            <div class="spec-list">
              <div class="spec"><span>Kamar tidur</span><strong>{{ villa.bedrooms }} kamar</strong></div>
              <div class="spec"><span>Kapasitas</span><strong>Maksimal {{ villa.capacity }} tamu</strong></div>
              <div class="spec"><span>Harga</span><strong>{{ formatIDR(villa.pricePerNight) }} / malam</strong></div>
            </div>

            <h3 class="mt-3">Tanggal yang sudah terisi</h3>
            <p class="muted" style="font-size:.88rem;">Reservasi aktif dan yang menunggu pembayaran menahan tanggal berikut.</p>
            <div v-if="villa.bookedRanges?.length" class="booked-list">
              <span v-for="range in villa.bookedRanges" :key="`${range.checkIn}-${range.checkOut}`" class="booked-chip">
                {{ formatDateID(range.checkIn) }} – {{ formatDateID(range.checkOut) }}
              </span>
            </div>
            <p v-else class="muted">Belum ada tanggal terisi. Villa siap dipesan.</p>
          </div>

          <aside class="card sticky">
            <span class="eyebrow">Reservasi</span>
            <h3>Pesan villa ini</h3>
            <form @submit.prevent="submit">
              <p class="field-hint mb-2">Tanggal mengikuti kalender villa di Bali ({{ VILLA_TIME_LABEL }}, UTC+8).</p>
              <div class="form-grid">
                <div class="field">
                  <label for="checkIn">Check-in</label>
                  <input id="checkIn" v-model="form.checkIn" class="input" type="date" :min="today" required>
                </div>
                <div class="field">
                  <label for="checkOut">Check-out</label>
                  <input id="checkOut" v-model="form.checkOut" class="input" type="date" :min="minCheckOut" required>
                </div>
              </div>

              <div v-if="checking" class="alert alert-info mb-2">Memeriksa ketersediaan…</div>
              <div v-else-if="availabilityError" class="alert alert-error mb-2">{{ availabilityError }}</div>
              <div v-else-if="availability?.available === true" class="alert alert-success mb-2">
                Tanggal tersedia untuk {{ nights }} malam.
              </div>
              <div v-else-if="availability?.available === false" class="alert alert-error mb-2">
                Tanggal sudah terisi{{ availability.conflict ? ` (${formatDateID(availability.conflict.checkIn)} – ${formatDateID(availability.conflict.checkOut)})` : '' }}.
                Pilih tanggal lain.
              </div>

              <div class="field">
                <label for="guests">Jumlah tamu</label>
                <input id="guests" v-model.number="form.guests" class="input" type="number" min="1" :max="villa.capacity">
                <span class="field-hint">Maksimal {{ villa.capacity }} tamu.</span>
              </div>

              <div class="field">
                <label for="name">Nama lengkap</label>
                <input id="name" v-model="form.guestName" class="input" required minlength="2" placeholder="Nama kamu">
              </div>
              <div class="field">
                <label for="email">Email</label>
                <input id="email" v-model="form.guestEmail" class="input" type="email" required placeholder="nama@email.com">
              </div>
              <div class="field">
                <label for="phone">Nomor telepon</label>
                <input id="phone" v-model="form.guestPhone" class="input" type="tel" required minlength="6" placeholder="08xxxxxxxxxx">
              </div>
              <div class="field">
                <label for="notes">Catatan <span class="muted">(opsional)</span></label>
                <textarea id="notes" v-model="form.notes" class="input" maxlength="500" placeholder="Permintaan khusus, jam kedatangan, dll." />
              </div>

              <div class="summary-box mb-2">
                <div class="summary-line">
                  <span>{{ formatIDR(villa.pricePerNight) }} × {{ nights || 0 }} malam</span>
                  <strong>{{ formatIDR(estimate) }}</strong>
                </div>
                <div class="summary-line total">
                  <span>Total</span>
                  <span>{{ formatIDR(estimate) }}</span>
                </div>
              </div>

              <div v-if="submitError" class="alert alert-error mb-2">{{ submitError }}</div>

              <button class="btn btn-block" type="submit" :disabled="submitting || checking">
                {{ submitting ? 'Memproses…' : 'Lanjut ke pembayaran' }}
              </button>
              <p class="field-hint mt-1">Pembayaran disimulasikan, tidak ada transaksi nyata.</p>
            </form>
          </aside>
        </div>
      </template>
    </div>
  </div>
</template>
