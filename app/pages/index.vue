<script setup lang="ts">
import type { PublicVilla } from '#shared/types/api'

const { data: villas } = await useFetch<PublicVilla[]>('/api/villas')

const heroImage = computed(() => villas.value?.[0]?.images?.[0])
const heroFailed = ref(false)
watch(() => heroImage.value?.url, () => { heroFailed.value = false })

const lookupCode = ref('')
function openBooking() {
  const code = lookupCode.value.trim().toUpperCase()
  if (code) navigateTo(`/bookings/${code}`)
}

useHead({ title: 'Villa Senja · Villa & reservasi di Ubud' })
</script>

<template>
  <div>
    <section class="hero">
      <div class="container hero-grid">
        <div>
          <span class="eyebrow">5 villa privat · Ubud, Bali</span>
          <h1>Tinggal sejenak di antara <em>sawah</em> dan pepohonan.</h1>
          <p class="lede">
            Pilih villa, tentukan tanggal menginap, dan selesaikan pembayaran simulasi.
            Ketersediaan diperiksa otomatis supaya tidak ada jadwal yang bertabrakan.
          </p>
          <div class="hero-actions">
            <NuxtLink to="/villas" class="btn btn-accent">Lihat villa &amp; pesan</NuxtLink>
            <NuxtLink to="/cek-reservasi" class="btn btn-outline">Cek reservasi</NuxtLink>
          </div>
          <div class="hero-facts">
            <div class="hero-fact"><strong>5</strong><span>Unit villa</span></div>
            <div class="hero-fact"><strong>1–6</strong><span>Tamu per unit</span></div>
            <div class="hero-fact"><strong>Ubud</strong><span>Bali, Indonesia</span></div>
          </div>
        </div>

        <div class="hero-media">
          <img
            v-if="heroImage && !heroFailed"
            :src="heroImage.url"
            :alt="heroImage.alt || 'Villa Senja'"
            @error="heroFailed = true"
          >
          <div v-else class="hero-media-fallback">Villa Senja</div>
          <span class="hero-media-caption">{{ villas?.[0]?.name ?? 'Villa Senja' }} · Ubud</span>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section-head spread">
          <div>
            <span class="eyebrow">Akomodasi</span>
            <h2>Pilihan villa</h2>
            <p class="lede">Lima unit dengan karakter berbeda, semua dengan area santai pribadi.</p>
          </div>
          <NuxtLink to="/villas" class="btn btn-outline btn-sm">Semua villa</NuxtLink>
        </div>

        <div v-if="villas?.length" class="villa-grid">
          <VillaCard v-for="villa in villas.slice(0, 6)" :key="villa.id" :villa="villa" />
        </div>
        <div v-else class="empty-state">Belum ada villa yang tersedia.</div>
      </div>
    </section>

    <section class="section" style="background: var(--paper-2);">
      <div class="container">
        <div class="section-head">
          <span class="eyebrow">Alur reservasi</span>
          <h2>Tiga langkah, tanpa jadwal bertabrakan.</h2>
        </div>
        <div class="steps">
          <div class="step">
            <div class="step-num">01</div>
            <h3>Pilih villa &amp; tanggal</h3>
            <p>Isi check-in dan check-out. Sistem langsung memeriksa ketersediaan unit.</p>
          </div>
          <div class="step">
            <div class="step-num">02</div>
            <h3>Lengkapi data tamu</h3>
            <p>Nama, email, dan nomor telepon untuk konfirmasi reservasi.</p>
          </div>
          <div class="step">
            <div class="step-num">03</div>
            <h3>Bayar (simulasi)</h3>
            <p>Selesaikan pembayaran demo, lalu reservasi berstatus terkonfirmasi.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="card" style="max-width: 760px; margin-inline: auto;">
          <span class="eyebrow">Sudah memesan?</span>
          <h2>Cek reservasi</h2>
          <p class="muted">Masukkan kode reservasi (contoh: VB-ABC123) untuk melihat status pembayaran.</p>
          <form class="lookup" @submit.prevent="openBooking">
            <input v-model="lookupCode" class="input" placeholder="VB-XXXXXX" aria-label="Kode reservasi">
            <button class="btn" type="submit">Cari reservasi</button>
          </form>
        </div>
      </div>
    </section>
  </div>
</template>
