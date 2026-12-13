<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <div class="bhq-eyebrow">{{ bt('pageEyebrow') }}</div>
        <h1>{{ bt('venuesTitle') }}</h1>
        <p>{{ bt('venuesSubtitle') }}</p>
      </div>
      <div class="bhq-head-actions">
        <button type="button" class="bhq-btn bhq-btn-primary" @click="openCreate" data-testid="add-venue-btn">
          ＋ {{ bt('addVenue') }}
        </button>
      </div>
    </div>

    <div class="bhq-filterbar">
      <div class="bhq-searchbox"><input v-model="search" type="search" class="bhq-input" :placeholder="bt('searchVenues')" /></div>
    </div>

    <div class="bhq-table-wrap">
      <table class="bhq-table">
        <thead>
          <tr>
            <th>{{ bt('venueName') }}</th>
            <th>{{ bt('concertCity') }}</th>
            <th>{{ bt('venueYear') }}</th>
            <th>{{ bt('venuePrevious') }}</th>
            <th>{{ bt('venueWindow') }}</th>
            <th>{{ bt('venueOutreach') }}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="filtered.length === 0">
            <td colspan="7" style="text-align: center; color: var(--bhq-muted);">{{ bt('noResults') }}</td>
          </tr>
          <tr v-for="v in filtered" :key="v.id">
            <td :data-label="bt('venueName')">
              <strong>{{ v.name }}</strong>
              <div v-if="safeUrl(v.source)">
                <a :href="safeUrl(v.source)" target="_blank" rel="noopener noreferrer" class="bhq-text-link" style="font-size: 11px;">
                  {{ bt('officialLink') }}
                </a>
              </div>
            </td>
            <td :data-label="bt('concertCity')">{{ v.city || '—' }}</td>
            <td :data-label="bt('venueYear')">{{ v.yearLabel || '—' }}</td>
            <td :data-label="bt('venuePrevious')">{{ v.previousDate || '—' }}</td>
            <td :data-label="bt('venueWindow')">{{ v.windowLabel || '—' }}</td>
            <td :data-label="bt('venueOutreach')">{{ v.outreach || '—' }}</td>
            <td><button type="button" class="bhq-btn bhq-btn-sm" @click="openEdit(v)">{{ bt('edit') }}</button></td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="modalOpen" class="bhq-modal-scrim" @click.self="modalOpen = false">
      <div class="bhq-modal" role="dialog" aria-modal="true">
        <div class="bhq-modal-head">
          <div>
            <small>{{ editingId ? bt('editRecord') : bt('createRecord') }}</small>
            <h2>{{ editingId ? bt('edit') : bt('addVenue') }}</h2>
          </div>
          <button type="button" class="bhq-close-btn" :aria-label="bt('close')" @click="modalOpen = false">×</button>
        </div>
        <form @submit.prevent="save">
          <div class="bhq-modal-body">
            <ConflictBanner :visible="Boolean(conflictLatest)" @load-latest="applyConflict" @cancel-edit="modalOpen = false" />
            <div class="bhq-field-grid">
              <div class="bhq-field">
                <label>{{ bt('yearLabel') }}</label>
                <input v-model="form.yearLabel" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label>{{ bt('concertCity') }}</label>
                <input v-model="form.city" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label>{{ bt('name') }}</label>
                <input v-model="form.name" type="text" class="bhq-input" required />
              </div>
              <div class="bhq-field">
                <label>{{ bt('previousDate') }}</label>
                <input v-model="form.previousDate" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label>{{ bt('windowLabel') }}</label>
                <input v-model="form.windowLabel" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label>{{ bt('source') }}</label>
                <input v-model="form.source" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label>{{ bt('outreach') }}</label>
                <textarea v-model="form.outreach" rows="3" class="bhq-textarea"></textarea>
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
import { safeUrl } from '../insightsUtils'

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
  return items.value.filter((v) =>
    [v.yearLabel, v.name, v.city, v.previousDate, v.windowLabel, v.outreach, v.source].some((x) => String(x || '').toLowerCase().includes(q))
  )
})

async function load() {
  try {
    const res = await apiClient.get('/booking/venues', { handleErrorLocally: true })
    items.value = res.data?.data || []
  } catch {
    items.value = []
  }
}

function openCreate() {
  editingId.value = null
  conflictLatest.value = null
  form.value = { yearLabel: '', name: '', city: '', previousDate: '', windowLabel: '', outreach: '', source: '', version: null }
  modalOpen.value = true
}

function openEdit(v) {
  editingId.value = v.id
  conflictLatest.value = null
  form.value = { ...v }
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
    if (editingId.value) await apiClient.put(`/booking/venues/${editingId.value}`, form.value, { handleErrorLocally: true })
    else await apiClient.post('/booking/venues', form.value, { handleErrorLocally: true })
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
    await apiClient.delete(`/booking/venues/${editingId.value}`, { params: { version: form.value.version }, handleErrorLocally: true })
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
