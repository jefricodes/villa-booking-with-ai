<script setup lang="ts">
import type { PublicVilla } from '#shared/types/api'

const props = defineProps<{ villa: PublicVilla }>()

const cover = computed(() => props.villa.images?.[0])
const failed = ref(false)
const price = computed(() => formatIDR(props.villa.pricePerNight))
const index = computed(() => String(props.villa.id).padStart(2, '0'))

watch(() => cover.value?.url, () => { failed.value = false })
</script>

<template>
  <NuxtLink :to="`/villas/${villa.slug}`" class="villa-card">
    <div class="villa-media">
      <img
        v-if="cover && !failed"
        :src="cover.url"
        :alt="cover.alt || villa.name"
        loading="lazy"
        @error="failed = true"
      >
      <div v-else class="villa-media-fallback">{{ villa.name }}</div>
      <span class="villa-index">{{ index }}</span>
    </div>
    <div class="villa-body">
      <div class="villa-title-row">
        <h3>{{ villa.name }}</h3>
        <span class="villa-arrow">↗</span>
      </div>
      <p class="villa-tagline">{{ villa.tagline }}</p>
      <div class="villa-meta">
        <span>{{ villa.bedrooms }} kamar</span>
        <span>{{ villa.capacity }} tamu</span>
      </div>
      <div class="villa-footer">
        <span class="price">{{ price }} <small>/ malam</small></span>
      </div>
    </div>
  </NuxtLink>
</template>
