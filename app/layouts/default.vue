<script setup lang="ts">
const route = useRoute()
const menuOpen = ref(false)

watch(() => route.fullPath, () => { menuOpen.value = false })
</script>

<template>
  <div>
    <header class="site-header">
      <div class="container header-inner">
        <NuxtLink to="/" class="brand">Villa Senja</NuxtLink>

        <nav id="site-nav" class="site-nav" :class="{ open: menuOpen }" aria-label="Navigasi utama">
          <NuxtLink to="/villas">Villa</NuxtLink>
          <NuxtLink to="/cek-reservasi">Reservasi</NuxtLink>
          <NuxtLink to="/admin" class="admin-link">Backoffice</NuxtLink>
        </nav>

        <button
          class="nav-toggle"
          type="button"
          :aria-expanded="menuOpen"
          aria-controls="site-nav"
          @click="menuOpen = !menuOpen"
        >
          <span>{{ menuOpen ? 'Tutup' : 'Menu' }}</span>
          <span class="nav-toggle-icon" :class="{ open: menuOpen }"><i /><i /></span>
        </button>
      </div>
    </header>

    <main>
      <slot />
    </main>

    <footer class="site-footer">
      <div class="container">
        <div class="footer-grid">
          <div>
            <h4>Villa Senja</h4>
            <p class="muted">Lima unit villa privat di Ubud, Bali. Tempat untuk melambat, menikmati hijau, dan menginap dengan tenang.</p>
          </div>
          <div>
            <h4>Jelajahi</h4>
            <p><NuxtLink to="/villas">Semua villa</NuxtLink></p>
            <p><NuxtLink to="/cek-reservasi">Cek reservasi</NuxtLink></p>
            <p><NuxtLink to="/admin">Backoffice</NuxtLink></p>
          </div>
          <div>
            <h4>Kontak</h4>
            <p>Jl. Raya Ubud No. 12, Bali</p>
            <p>+62 812 0000 0000</p>
            <p>hello@villasenja.id</p>
          </div>
        </div>
        <div class="footer-bottom">
          <span>© {{ new Date().getFullYear() }} Villa Senja</span>
          <span>Reservasi demo · Nuxt · Cloudflare</span>
        </div>
      </div>
    </footer>
  </div>
</template>
