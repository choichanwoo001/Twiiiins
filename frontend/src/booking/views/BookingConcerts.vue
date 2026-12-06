<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <p class="bhq-eyebrow">TWIIIINS BOOKING HQ</p>
        <h1>{{ bt('concertsTitle') }}</h1>
        <p>{{ bt('concertsSubtitle') }}</p>
      </div>
      <div class="bhq-head-actions">
        <button type="button" class="bhq-btn bhq-btn-primary" @click="openCreate()" data-testid="add-concert-btn">
          + {{ bt('addConcert') }}
        </button>
      </div>
    </div>

    <!-- Show History Insights -->
    <ShowInsightsPanel :concerts="items" />

    <!-- Archive Metrics Strip -->
    <div class="bhq-history-metrics">
      <span><strong>{{ completedTwiiiinsCount }}</strong> {{ bt('recordedShowsMetric') }}</span>
      <span><strong>{{ completedTheatreCount }}</strong> {{ bt('theatreShowsMetric') }}</span>
    </div>

    <div class="bhq-filterbar">
      <input v-model="search" type="search" class="bhq-input" :placeholder="bt('search')" style="flex: 1 1 200px;" />
      <select v-model="yearFilter" class="bhq-select" data-testid="concert-year-filter">
        <option value="all">{{ bt('allYears') }}</option>
        <option v-for="y in availableYears" :key="y" :value="y">{{ y }}</option>
      </select>
      <select v-model="kindFilter" class="bhq-select">
        <option value="">{{ bt('all') }} ({{ bt('concertKind') }})</option>
        <option v-for="k in CONCERT_KIND_OPTIONS" :key="k" :value="k">{{ k }}</option>
      </select>
      <label style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px;">
        <input type="checkbox" v-model="reviewOnly" />
        {{ bt('needsReview') }}
      </label>
    </div>

    <div class="bhq-table-wrap">
      <table class="bhq-table">
        <thead>
          <tr>
            <th>{{ bt('concertDate') }}</th>
            <th>{{ bt('concertTitle') }}</th>
            <th>{{ bt('concertCity') }}</th>
            <th>{{ bt('showTypeLabel') }}</th>
            <th>{{ bt('timelineStatus') }}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="filtered.length === 0">
            <td colspan="6" style="text-align: center; color: var(--bhq-muted);">{{ bt('noResults') }}</td>
          </tr>
          <tr v-for="item in filtered" :key="item.id">
            <td :data-label="bt('concertDate')">
              <strong>{{ item.date }}</strong>
              <span v-if="item.endDate"> – {{ item.endDate }}</span>
            </td>
            <td :data-label="bt('concertTitle')">
              <strong>{{ item.title }}</strong>
              <span v-if="item.needsReview" class="bhq-pill review" style="margin-left: 6px;">{{ bt('needsReview') }}</span>
              <div v-if="item.notes" style="font-size: 11px; color: var(--bhq-muted); margin-top: 2px;">{{ item.notes }}</div>
            </td>
            <td :data-label="bt('concertCity')">{{ item.city || '—' }}</td>
            <td :data-label="bt('showTypeLabel')">
              <span class="bhq-pill">{{ inferShowType(item) }}</span>
            </td>
            <td :data-label="bt('timelineStatus')">
              <span class="bhq-pill" :class="timelineClass(item)">{{ timelineLabel(item) }}</span>
            </td>
            <td>
              <button type="button" class="bhq-btn bhq-btn-sm" @click="openEdit(item)">{{ bt('edit') }}</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="modalOpen" class="bhq-modal-scrim" @click.self="closeModal">
      <div class="bhq-modal" role="dialog" aria-modal="true" data-testid="concert-modal">
        <div class="bhq-modal-head">
          <h2>{{ editingId ? bt('edit') : bt('addConcert') }}</h2>
          <button type="button" class="bhq-btn bhq-btn-sm" @click="closeModal">{{ bt('close') }}</button>
        </div>
        <form @submit.prevent="save">
          <div class="bhq-modal-body">
            <ConflictBanner
              :visible="Boolean(conflictLatest)"
              @load-latest="applyConflictLatest"
              @cancel-edit="closeModal"
            />
            <div class="bhq-field-grid">
              <div class="bhq-field">
                <label for="bc-date">{{ bt('concertDate') }}</label>
                <input id="bc-date" v-model="form.date" type="date" class="bhq-input" required />
              </div>
              <div class="bhq-field">
                <label for="bc-end">{{ bt('concertEndDate') }}</label>
                <input id="bc-end" v-model="form.endDate" type="date" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label for="bc-title">{{ bt('concertTitle') }}</label>
                <input id="bc-title" v-model="form.title" type="text" class="bhq-input" required />
              </div>
              <div class="bhq-field span-2">
                <label for="bc-city">{{ bt('concertCity') }}</label>
                <input id="bc-city" v-model="form.city" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label for="bc-loc-city">{{ bt('locationCity') }}</label>
                <input id="bc-loc-city" v-model="form.locationCity" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label for="bc-country">{{ bt('countryLabel') }}</label>
                <select id="bc-country" v-model="form.country" class="bhq-select">
                  <option v-for="c in COUNTRY_OPTIONS" :key="c" :value="c">{{ c || '—' }}</option>
                </select>
              </div>
              <div class="bhq-field">
                <label for="bc-show-type">{{ bt('showTypeLabel') }}</label>
                <select id="bc-show-type" v-model="form.showType" class="bhq-select">
                  <option value="">—</option>
                  <option v-for="st in SHOW_TYPE_OPTIONS" :key="st" :value="st">{{ st }}</option>
                </select>
              </div>
              <div class="bhq-field">
                <label for="bc-kind">{{ bt('concertKind') }}</label>
                <select id="bc-kind" v-model="form.kind" class="bhq-select">
                  <option v-for="k in CONCERT_KIND_OPTIONS" :key="k" :value="k">{{ k }}</option>
                </select>
              </div>
              <div class="bhq-field span-2">
                <label for="bc-notes">{{ bt('concertNotes') }}</label>
                <textarea id="bc-notes" v-model="form.notes" rows="3" class="bhq-textarea"></textarea>
              </div>
              <div class="bhq-field span-2">
                <label style="display: inline-flex; align-items: center; gap: 6px;">
                  <input type="checkbox" v-model="form.needsReview" />
                  {{ bt('needsReview') }}
                </label>
              </div>
            </div>
          </div>
          <div class="bhq-modal-foot">
            <div>
              <button v-if="editingId" type="button" class="bhq-btn bhq-btn-danger" :disabled="saving" @click="removeItem">
                {{ bt('delete') }}
              </button>
            </div>
            <div style="display: flex; gap: 8px;">
              <button type="button" class="bhq-btn" @click="closeModal">{{ bt('cancel') }}</button>
              <button type="submit" class="bhq-btn bhq-btn-primary" :disabled="saving" data-testid="concert-save-btn">
                {{ bt('save') }}
              </button>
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
import ShowInsightsPanel from '../components/ShowInsightsPanel.vue'
import {
  COUNTRY_OPTIONS,
  SHOW_TYPE_OPTIONS,
  CONCERT_KIND_OPTIONS,
  inferShowType,
  isPastConcert,
  todayIso
} from '../insightsUtils'

const route = useRoute()
const router = useRouter()
const bookingStore = useBookingStore()

const items = ref([])
const search = ref('')
const yearFilter = ref('all')
const kindFilter = ref('')
const reviewOnly = ref(false)
const modalOpen = ref(false)
const editingId = ref(null)
const saving = ref(false)
const conflictLatest = ref(null)
const form = ref(emptyForm())

function emptyForm(initialDate = '') {
  return {
    date: initialDate,
    endDate: '',
    title: '',
    city: '',
    locationCity: '',
    country: '',
    showType: '',
    kind: 'TWIIIINS',
    notes: '',
    needsReview: false,
    version: null
  }
}

const availableYears = computed(() =>
  [...new Set(items.value.map((i) => String(i.date || '').slice(0, 4)).filter(Boolean))].sort((a, b) => b.localeCompare(a))
)

const completedTwiiiinsCount = computed(
  () => items.value.filter((i) => !i.needsReview && isPastConcert(i) && i.kind !== 'Theatre').length
)

const completedTheatreCount = computed(
  () => items.value.filter((i) => !i.needsReview && isPastConcert(i) && i.kind === 'Theatre').length
)

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return items.value.filter((item) => {
    if (yearFilter.value !== 'all' && !String(item.date || '').startsWith(yearFilter.value)) return false
    if (kindFilter.value && item.kind !== kindFilter.value) return false
    if (reviewOnly.value && !item.needsReview) return false
    if (!q) return true
    return [item.date, item.title, item.city, item.locationCity, item.country, item.showType, item.notes].some((v) =>
      String(v || '').toLowerCase().includes(q)
    )
  })
})

function timelineLabel(item) {
  if (item.needsReview) return bt('timelineCheck')
  return String(item.date || '') < todayIso() ? bt('timelinePlayed') : bt('timelineUpcoming')
}

function timelineClass(item) {
  if (item.needsReview) return 'review'
  return String(item.date || '') < todayIso() ? 'fixed' : 'open'
}

async function load() {
  try {
    const res = await apiClient.get('/booking/concerts', { handleErrorLocally: true })
    items.value = res.data?.data || []
  } catch {
    items.value = []
  }
}

function openCreate(initialDate = '') {
  editingId.value = null
  conflictLatest.value = null
  form.value = emptyForm(initialDate)
  modalOpen.value = true
}

function populateForm(item) {
  form.value = {
    date: item.date || '',
    endDate: item.endDate || '',
    title: item.title || '',
    city: item.city || '',
    locationCity: item.locationCity || '',
    country: item.country || '',
    showType: item.showType || '',
    kind: item.kind || 'TWIIIINS',
    notes: item.notes || '',
    needsReview: Boolean(item.needsReview),
    version: item.version ?? null
  }
}

function openEdit(item) {
  editingId.value = item.id
  conflictLatest.value = null
  populateForm(item)
  modalOpen.value = true
}

function closeModal() {
  modalOpen.value = false
  conflictLatest.value = null
}

function applyConflictLatest() {
  if (!conflictLatest.value) return
  const idx = items.value.findIndex((i) => i.id === conflictLatest.value.id)
  if (idx >= 0) items.value[idx] = conflictLatest.value
  populateForm(conflictLatest.value)
  conflictLatest.value = null
}

async function save() {
  saving.value = true
  conflictLatest.value = null
  const payload = {
    ...form.value,
    endDate: form.value.endDate || null
  }
  try {
    if (editingId.value) {
      await apiClient.put(`/booking/concerts/${editingId.value}`, payload, { handleErrorLocally: true })
    } else {
      await apiClient.post('/booking/concerts', payload, { handleErrorLocally: true })
    }
    await load()
    bookingStore.showToast(bt('save'))
    closeModal()
  } catch (err) {
    if (err.response?.status === 409 && err.response?.data?.data) {
      conflictLatest.value = err.response.data.data
    } else {
      bookingStore.showToast(err.response?.data?.error?.message || 'Save failed')
    }
  } finally {
    saving.value = false
  }
}

async function removeItem() {
  if (!editingId.value) return
  saving.value = true
  try {
    const params = form.value.version !== null ? { version: form.value.version } : {}
    await apiClient.delete(`/booking/concerts/${editingId.value}`, { params, handleErrorLocally: true })
    await load()
    bookingStore.showToast(bt('delete'))
    closeModal()
  } catch (err) {
    if (err.response?.status === 409 && err.response?.data?.data) {
      conflictLatest.value = err.response.data.data
    } else {
      bookingStore.showToast(err.response?.data?.error?.message || 'Delete failed')
    }
  } finally {
    saving.value = false
  }
}

function checkQueryOpen() {
  if (route.query.new === '1') {
    const prefillDate = typeof route.query.date === 'string' ? route.query.date : ''
    openCreate(prefillDate)
    router.replace({ path: route.path })
  }
}

watch(() => route.query, checkQueryOpen)

onMounted(() => {
  load()
  checkQueryOpen()
})
</script>
