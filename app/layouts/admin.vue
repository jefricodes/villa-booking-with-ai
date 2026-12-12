<script setup lang="ts">
// Never let search engines index the backoffice, even during client-side
// navigation (the server also sends X-Robots-Tag).
useHead({ meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

async function logout() {
  await $fetch('/api/admin/logout', { method: 'POST' })
  await navigateTo('/admin/login')
}
</script>

<template>
  <div class="admin-shell">
    <aside class="admin-sidebar">
      <NuxtLink to="/admin" class="admin-brand">
        <span class="admin-brand-name">Villa Senja</span>
        <span class="admin-brand-tag">Admin</span>
      </NuxtLink>

      <nav class="admin-nav">
        <NuxtLink to="/admin">Dashboard</NuxtLink>
        <NuxtLink to="/admin/bookings">Reservasi</NuxtLink>
        <NuxtLink to="/admin/villas">Villa &amp; foto</NuxtLink>
      </nav>

      <div class="admin-sidebar-foot">
        <NuxtLink to="/" target="_blank">Lihat situs ↗</NuxtLink>
        <button type="button" @click="logout">Keluar</button>
      </div>
    </aside>

    <div class="admin-content">
      <main class="admin-main">
        <div class="container">
          <slot />
        </div>
      </main>
    </div>
  </div>
</template>
