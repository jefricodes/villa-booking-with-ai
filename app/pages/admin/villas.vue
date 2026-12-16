<script setup lang="ts">
definePageMeta({ layout: 'admin' })

interface AdminVillaImage {
  id: number
  url: string
  alt: string
  sortOrder: number
}

interface AdminVilla {
  id: number
  slug: string
  name: string
  bedrooms: number
  pricePerNight: number
  capacity: number
  active: boolean
  images: AdminVillaImage[]
}

interface Draft {
  pricePerNight: number
  capacity: number
  active: boolean
}

const { data: villas, refresh } = await useFetch<AdminVilla[]>('/api/admin/villas')

const drafts = reactive<Record<number, Draft>>({})
const newImages = reactive<Record<number, { url: string, alt: string }>>({})
const savingId = ref<number | null>(null)
const savedId = ref<number | null>(null)
const busyImage = ref<number | null>(null)
const addingId = ref<number | null>(null)
const actionError = ref('')

const serverState = new Map<number, Draft>()

function toDraft(villa: Pick<AdminVilla, 'pricePerNight' | 'capacity' | 'active'>): Draft {
  return {
    pricePerNight: villa.pricePerNight,
    capacity: villa.capacity,
    active: villa.active,
  }
}

function sameDraft(a: Draft, b: Draft): boolean {
  return a.pricePerNight === b.pricePerNight && a.capacity === b.capacity && a.active === b.active
}

// FIX(reactivity): seed draft state in a watcher instead of writing to
// reactive state inside a computed. Mutating during a computed can trigger
// extra renders and Vue warnings. Refresh server values only for cards without
// unsaved local edits.
function seedDrafts(list: AdminVilla[]) {
  for (const villa of list) {
    const next = toDraft(villa)
    const previous = serverState.get(villa.id)
    const draft = drafts[villa.id]
    if (!draft || !previous || sameDraft(draft, previous)) {
      drafts[villa.id] = { ...next }
    }
    serverState.set(villa.id, next)
    if (!newImages[villa.id]) {
      newImages[villa.id] = { url: '', alt: '' }
    }
  }
}

watch(villas, (list) => { if (list) seedDrafts(list) }, { immediate: true })

// Combine each villa with its editable draft state. Indexed access is
// undefined-checked by the project's strict TS config, so skip incomplete rows
// instead of using non-null assertions in the template.
type VillaRow = { villa: AdminVilla, draft: Draft, imageDraft: { url: string, alt: string } }
const rows = computed<VillaRow[]>(() => (villas.value ?? []).flatMap((villa) => {
  const draft = drafts[villa.id]
  const imageDraft = newImages[villa.id]
  if (!draft || !imageDraft) return []
  return [{ villa, draft, imageDraft }]
}))

async function saveSettings(id: number) {
  actionError.value = ''
  savedId.value = null
  savingId.value = id
  try {
    const updated = await $fetch<Pick<AdminVilla, 'pricePerNight' | 'capacity' | 'active'>>(`/api/admin/villas/${id}`, { method: 'PATCH', body: drafts[id] })
    const saved = toDraft(updated)
    serverState.set(id, { ...saved })
    drafts[id] = { ...saved }
    await refresh()
    savedId.value = id
    setTimeout(() => { if (savedId.value === id) savedId.value = null }, 2500)
  }
  catch (err: unknown) {
    actionError.value = apiErrorMessage(err, 'Gagal menyimpan perubahan.')
  }
  finally {
    savingId.value = null
  }
}

async function addImage(villa: AdminVilla) {
  const draft = newImages[villa.id]
  if (!draft?.url.trim()) return
  actionError.value = ''
  addingId.value = villa.id
  try {
    await $fetch(`/api/admin/villas/${villa.id}/images`, {
      method: 'POST',
      body: { url: draft.url.trim(), alt: draft.alt.trim() },
    })
    draft.url = ''
    draft.alt = ''
    await refresh()
  }
  catch (err: unknown) {
    actionError.value = apiErrorMessage(err, 'Gagal menyimpan perubahan.')
  }
  finally {
    addingId.value = null
  }
}

async function moveImage(villaId: number, imageId: number, move: 'up' | 'down') {
  actionError.value = ''
  busyImage.value = imageId
  try {
    await $fetch(`/api/admin/villas/${villaId}/images/${imageId}`, { method: 'PATCH', body: { move } })
    await refresh()
  }
  catch (err: unknown) {
    actionError.value = apiErrorMessage(err, 'Gagal menyimpan perubahan.')
  }
  finally {
    busyImage.value = null
  }
}

async function saveAlt(villaId: number, image: AdminVillaImage) {
  actionError.value = ''
  busyImage.value = image.id
  try {
    await $fetch(`/api/admin/villas/${villaId}/images/${image.id}`, { method: 'PATCH', body: { alt: image.alt } })
    await refresh()
  }
  catch (err: unknown) {
    actionError.value = apiErrorMessage(err, 'Gagal menyimpan perubahan.')
  }
  finally {
    busyImage.value = null
  }
}

async function removeImage(villaId: number, imageId: number) {
  if (!confirm('Hapus foto ini?')) return
  actionError.value = ''
  busyImage.value = imageId
  try {
    await $fetch(`/api/admin/villas/${villaId}/images/${imageId}`, { method: 'DELETE' })
    await refresh()
  }
  catch (err: unknown) {
    actionError.value = apiErrorMessage(err, 'Gagal menyimpan perubahan.')
  }
  finally {
    busyImage.value = null
  }
}

useHead({ title: 'Backoffice · Villa' })
</script>

<template>
  <div>
    <div class="spread mb-2">
      <div>
        <span class="eyebrow">Katalog</span>
        <h1 style="font-size: 2.2rem;">Villa</h1>
        <p class="muted" style="margin:0;">Atur harga, kapasitas, status tampil, dan galeri foto.</p>
      </div>
    </div>

    <div v-if="actionError" class="alert alert-error mb-2">{{ actionError }}</div>

    <article v-for="row in rows" :key="row.villa.id" class="card admin-villa">
      <div class="admin-villa-head">
        <div>
          <span class="eyebrow" style="margin-bottom:.3rem;">Villa {{ String(row.villa.id).padStart(2, '0') }}</span>
          <h3>{{ row.villa.name }}</h3>
          <p class="muted" style="margin:0; font-size:.8rem;">{{ row.villa.slug }} · {{ row.villa.bedrooms }} kamar</p>
        </div>
        <label class="switch">
          <input v-model="row.draft.active" type="checkbox">
          Tampil di situs
        </label>
      </div>

      <div class="admin-villa-settings">
        <div class="field">
          <label>Harga / malam</label>
          <input v-model.number="row.draft.pricePerNight" class="input" type="number" min="1" step="50000">
        </div>
        <div class="field">
          <label>Kapasitas</label>
          <input v-model.number="row.draft.capacity" class="input" type="number" min="1" max="20">
        </div>
        <div class="row" style="gap:.5rem;">
          <span v-if="savedId === row.villa.id" class="badge badge-confirmed">Tersimpan</span>
          <button class="btn btn-sm" :disabled="savingId === row.villa.id" @click="saveSettings(row.villa.id)">
            {{ savingId === row.villa.id ? 'Menyimpan…' : 'Simpan' }}
          </button>
        </div>
      </div>

      <div class="gallery-admin-head">
        <h4>Foto villa</h4>
        <span class="muted" style="font-size:.74rem;">Foto pertama menjadi cover</span>
      </div>

      <div v-if="row.villa.images?.length" class="gallery-admin-grid">
        <div v-for="(image, index) in row.villa.images" :key="image.id" class="gallery-admin-item">
          <img :src="image.url" :alt="image.alt || row.villa.name">
          <input v-model="image.alt" class="input" placeholder="Deskripsi foto" @change="saveAlt(row.villa.id, image)">
          <div class="gallery-admin-actions">
            <button type="button" :disabled="index === 0 || busyImage === image.id" @click="moveImage(row.villa.id, image.id, 'up')">↑</button>
            <button type="button" :disabled="index === row.villa.images.length - 1 || busyImage === image.id" @click="moveImage(row.villa.id, image.id, 'down')">↓</button>
            <button type="button" :disabled="busyImage === image.id" @click="removeImage(row.villa.id, image.id)">Hapus</button>
          </div>
        </div>
      </div>
      <div v-else class="gallery-empty">Belum ada foto. Tambahkan URL foto di bawah.</div>

      <form class="gallery-add" @submit.prevent="addImage(row.villa)">
        <input v-model="row.imageDraft.url" class="input" placeholder="/images/villas/nama.jpg atau https://…">
        <input v-model="row.imageDraft.alt" class="input" placeholder="Deskripsi foto">
        <button class="btn btn-sm" type="submit" :disabled="addingId === row.villa.id">
          {{ addingId === row.villa.id ? 'Menambah…' : 'Tambah foto' }}
        </button>
      </form>
    </article>
  </div>
</template>
