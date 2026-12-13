<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <div class="bhq-eyebrow">{{ bt('pageEyebrow') }}</div>
        <h1>{{ bt('contactsTitle') }}</h1>
        <p>{{ bt('contactsSubtitle') }}</p>
      </div>
      <div class="bhq-head-actions">
        <button type="button" class="bhq-btn bhq-btn-primary" @click="openCreate" data-testid="add-contact-btn">
          ＋ {{ bt('addContact') }}
        </button>
      </div>
    </div>

    <div class="bhq-filterbar">
      <div class="bhq-searchbox"><input v-model="search" type="search" class="bhq-input" :placeholder="bt('searchContacts')" /></div>
    </div>

    <div v-if="filtered.length === 0" class="bhq-panel" style="text-align: center; color: var(--bhq-muted);">
      {{ bt('noResults') }}
    </div>
    <div v-else class="bhq-cards-grid" data-testid="contacts-grid">
      <article v-for="c in filtered" :key="c.id" class="bhq-contact-card">
        <div class="bhq-contact-org">
          {{ c.organization }}<span v-if="c.city"> · {{ c.city }}</span>
        </div>
        <div>
          <h3>{{ c.person || c.organization }}</h3>
          <p v-if="c.role" class="bhq-contact-role">{{ c.role }}</p>
        </div>
        <div class="bhq-contact-info">
          <div v-if="c.email">
            ✉ <a v-if="mailLink(c.email)" :href="mailLink(c.email)" :title="bt('writeEmail')">{{ c.email }}</a>
            <span v-else>{{ c.email }}</span>
          </div>
          <div v-if="c.phone">
            ☎ <a v-if="phoneLink(c.phone)" :href="phoneLink(c.phone)" :title="bt('callPhone')">{{ c.phone }}</a>
            <span v-else>{{ c.phone }}</span>
          </div>
          <div v-if="c.notes" style="color: var(--bhq-muted); font-size: 12px;">{{ c.notes }}</div>
        </div>
        <div class="bhq-contact-footer">
          <span style="font-size: 11px; color: var(--bhq-muted);">{{ c.reference || bt('contactsDirectory') }}</span>
          <button type="button" class="bhq-btn bhq-btn-sm" @click="openEdit(c)">{{ bt('edit') }}</button>
        </div>
      </article>
    </div>

    <div v-if="modalOpen" class="bhq-modal-scrim" @click.self="modalOpen = false">
      <div class="bhq-modal" role="dialog" aria-modal="true">
        <div class="bhq-modal-head">
          <div>
            <small>{{ editingId ? bt('editRecord') : bt('createRecord') }}</small>
            <h2>{{ editingId ? bt('edit') : bt('addContact') }}</h2>
          </div>
          <button type="button" class="bhq-close-btn" :aria-label="bt('close')" @click="modalOpen = false">×</button>
        </div>
        <form @submit.prevent="save">
          <div class="bhq-modal-body">
            <ConflictBanner :visible="Boolean(conflictLatest)" @load-latest="applyConflict" @cancel-edit="modalOpen = false" />
            <div class="bhq-field-grid">
              <div class="bhq-field span-2">
                <label>{{ bt('organization') }}</label>
                <input v-model="form.organization" type="text" class="bhq-input" required />
              </div>
              <div class="bhq-field">
                <label>{{ bt('person') }}</label>
                <input v-model="form.person" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label>{{ bt('role') }}</label>
                <input v-model="form.role" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label>{{ bt('concertCity') }}</label>
                <input v-model="form.city" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label>{{ bt('email') }}</label>
                <input v-model="form.email" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label>{{ bt('phone') }}</label>
                <input v-model="form.phone" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label>{{ bt('reference') }}</label>
                <input v-model="form.reference" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label>{{ bt('concertNotes') }}</label>
                <textarea v-model="form.notes" rows="3" class="bhq-textarea"></textarea>
              </div>
            </div>
          </div>
          <div class="bhq-modal-foot">
            <div>
              <button v-if="editingId" type="button" class="bhq-btn bhq-btn-danger" @click="removeItem">{{ bt('delete') }}</button>
            </div>
            <div style="display: flex; gap: 8px;">
              <button type="button" class="bhq-btn" @click="modalOpen = false">{{ bt('cancel') }}</button>
              <button type="submit" class="bhq-btn bhq-btn-primary" :disabled="saving">{{ bt('save') }}</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import apiClient from '../../api/axios'
import { bt } from '../i18n'
import { useBookingStore } from '../useBookingStore'
import ConflictBanner from '../components/ConflictBanner.vue'
import { mailLink, phoneLink } from '../insightsUtils'

const route = useRoute()
const router = useRouter()
const bookingStore = useBookingStore()
const items = ref([])
const search = ref('')
const modalOpen = ref(false)
const editingId = ref(null)
const saving = ref(false)
const conflictLatest = ref(null)
const form = ref({})

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return items.value
  return items.value.filter((c) =>
    [c.organization, c.person, c.role, c.city, c.email, c.phone, c.notes, c.reference].some((x) => String(x || '').toLowerCase().includes(q))
  )
})

async function load() {
  try {
    const res = await apiClient.get('/booking/contacts', { handleErrorLocally: true })
    items.value = res.data?.data || []
  } catch {
    items.value = []
  }
}

function openCreate() {
  editingId.value = null
  conflictLatest.value = null
  form.value = { organization: '', city: '', person: '', role: '', email: '', phone: '', notes: '', reference: '', version: null }
  modalOpen.value = true
}

function openEdit(c) {
  editingId.value = c.id
  conflictLatest.value = null
  form.value = { ...c }
  modalOpen.value = true
}

function applyConflict() {
  if (!conflictLatest.value) return
  form.value = { ...conflictLatest.value }
  conflictLatest.value = null
}

async function save() {
  saving.value = true
  conflictLatest.value = null
  try {
    if (editingId.value) await apiClient.put(`/booking/contacts/${editingId.value}`, form.value, { handleErrorLocally: true })
    else await apiClient.post('/booking/contacts', form.value, { handleErrorLocally: true })
    await load()
    bookingStore.showToast('Saved')
    modalOpen.value = false
  } catch (err) {
    if (err.response?.status === 409 && err.response?.data?.data) conflictLatest.value = err.response.data.data
    else bookingStore.showToast(err.response?.data?.error?.message || 'Save failed')
  } finally {
    saving.value = false
  }
}

async function removeItem() {
  saving.value = true
  try {
    await apiClient.delete(`/booking/contacts/${editingId.value}`, { params: { version: form.value.version }, handleErrorLocally: true })
    await load()
    modalOpen.value = false
  } catch (err) {
    if (err.response?.status === 409 && err.response?.data?.data) conflictLatest.value = err.response.data.data
  } finally {
    saving.value = false
  }
}

function checkQueryOpen() {
  if (route.query.new === '1') {
    openCreate()
    router.replace({ path: route.path })
  }
}

watch(() => route.query, checkQueryOpen)
onMounted(() => {
  load()
  checkQueryOpen()
})
</script>
