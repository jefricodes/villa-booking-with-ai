<script setup lang="ts">
const email = ref('')
const password = ref('')
const submitting = ref(false)
const error = ref('')

async function login() {
  error.value = ''
  submitting.value = true
  try {
    await $fetch('/api/admin/login', { method: 'POST', body: { email: email.value, password: password.value } })
    await navigateTo('/admin')
  }
  catch (err: any) {
    error.value = err?.data?.statusMessage || 'Email atau password salah.'
  }
  finally {
    submitting.value = false
  }
}

useHead({ title: 'Backoffice · Villa Senja' })

// FIX: skip the login form when a valid session already exists.
onMounted(async () => {
  try {
    await $fetch('/api/admin/me')
    await navigateTo('/admin')
  }
  catch {
    // Not signed in: stay on the form.
  }
})
</script>

<template>
  <div class="login-wrap">
    <div class="card login-card">
      <span class="eyebrow" style="color: var(--accent-dark);">Backoffice</span>
      <h1 style="font-size: 1.9rem;">Masuk admin</h1>
      <p class="muted">Kelola reservasi dan ketersediaan villa.</p>
      <form @submit.prevent="login">
        <div class="field">
          <label for="email">Email</label>
          <input id="email" v-model="email" class="input" type="email" required autofocus placeholder="admin@example.com">
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input id="password" v-model="password" class="input" type="password" required placeholder="••••••••">
        </div>
        <div v-if="error" class="alert alert-error mb-2">{{ error }}</div>
        <button class="btn btn-block" type="submit" :disabled="submitting">
          {{ submitting ? 'Memeriksa…' : 'Masuk' }}
        </button>
      </form>
    </div>
  </div>
</template>
