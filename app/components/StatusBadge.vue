<script setup lang="ts">
const props = defineProps<{ status: string }>()

const labels: Record<string, string> = {
  pending_payment: 'Menunggu bayar',
  confirmed: 'Terkonfirmasi',
  cancelled: 'Dibatalkan',
  expired: 'Kedaluwarsa',
}

const label = computed(() => labels[props.status] ?? props.status)
</script>

<template>
  <span class="badge" :class="`badge-${status}`">{{ label }}</span>
</template>
