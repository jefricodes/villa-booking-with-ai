<script setup lang="ts">
const code = ref('')
function open() {
  const value = code.value.trim().toUpperCase()
  if (value) navigateTo(`/bookings/${value}`)
}
useHead({ title: 'Cek reservasi · Villa Senja' })
</script>

<template>
  <section class="section">
    <div class="container" style="max-width: 620px;">
      <div class="card">
        <h1>Cek reservasi</h1>
        <p class="muted">Masukkan kode reservasi yang kamu terima setelah memesan.</p>
        <form class="lookup" @submit.prevent="open">
          <input v-model="code" class="input" placeholder="VB-XXXXXXXXXX" aria-label="Kode reservasi" maxlength="13" autofocus>
          <button class="btn" type="submit">Cari</button>
        </form>
      </div>
    </div>
  </section>
</template>
