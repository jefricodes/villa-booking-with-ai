<script setup lang="ts">
import type { PublicVilla } from '#shared/types/api'

const { data: villas } = await useFetch<PublicVilla[]>('/api/villas')
useHead({ title: 'Villa · Villa Senja' })
</script>

<template>
  <div>
    <section class="section" style="padding-bottom: 0;">
      <div class="container">
        <div class="section-head">
          <span class="eyebrow" style="color: var(--accent-dark);">Akomodasi</span>
          <h1>Lima villa, lima suasana.</h1>
          <p class="muted">
            Semua unit memiliki area privat dan bisa dipesan per malam.
            Kapasitas tamu tercantum di setiap villa.
          </p>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div v-if="villas?.length" class="villa-grid">
          <VillaCard v-for="villa in villas" :key="villa.id" :villa="villa" />
        </div>
        <div v-else class="empty-state">Belum ada villa yang tersedia.</div>
      </div>
    </section>
  </div>
</template>
