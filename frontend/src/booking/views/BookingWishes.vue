<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <div class="bhq-eyebrow">{{ bt('pageEyebrow') }}</div>
        <h1>{{ bt('wishesTitle') }}</h1>
        <p>{{ bt('wishesSubtitle') }}</p>
      </div>
      <div class="bhq-head-actions">
        <button v-if="activeTab === 'wishes'" type="button" class="bhq-btn bhq-btn-primary" @click="openWishCreate" data-testid="add-wish-btn">
          ＋ {{ bt('addWish') }}
        </button>
        <button v-else type="button" class="bhq-btn bhq-btn-primary" @click="openLeadCreate" data-testid="add-lead-btn">
          ＋ {{ bt('addLead') }}
        </button>
      </div>
    </div>

    <div class="bhq-tabs">
      <button type="button" class="bhq-tab" :class="{ active: activeTab === 'wishes' }" @click="activeTab = 'wishes'">
        {{ bt('tabWishes') }} <span class="bhq-count">({{ wishes.length }})</span>
      </button>
      <button type="button" class="bhq-tab" :class="{ active: activeTab === 'leads' }" @click="activeTab = 'leads'">
        {{ bt('tabLeads') }} <span class="bhq-count">({{ leads.length }})</span>
      </button>
    </div>

    <div class="bhq-filterbar">
      <div class="bhq-searchbox"><input v-model="search" type="search" class="bhq-input" :placeholder="bt('searchWishes')" /></div>
      <select v-model="stageFilter" class="bhq-select" data-testid="wishes-stage-filter">
        <option value="">{{ bt('allStages') }}</option>
        <option v-for="st in availableStages" :key="st" :value="st">{{ st }}</option>
      </select>
      <select v-if="activeTab === 'wishes'" v-model="priorityFilter" class="bhq-select">
        <option value="">{{ bt('all') }} ({{ bt('priority') }})</option>
        <option value="High">High</option>
        <option value="Medium">Medium</option>
        <option value="Low">Low</option>
      </select>
    </div>

    <!-- Wishes Table -->
    <div v-if="activeTab === 'wishes'" class="bhq-table-wrap">
      <table class="bhq-table">
        <thead>
          <tr>
            <th>{{ bt('priority') }}</th>
            <th>{{ bt('wishName') }}</th>
            <th>{{ bt('concertCity') }}</th>
            <th>{{ bt('preferredDate') }}</th>
            <th>{{ bt('wishPerson') }}</th>
            <th>{{ bt('stage') }}</th>
            <th>{{ bt('contacted') }}</th>
            <th>{{ bt('booked') }}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="filteredWishes.length === 0">
            <td colspan="9" style="text-align: center; color: var(--bhq-muted);">{{ bt('noResults') }}</td>
          </tr>
          <tr v-for="w in filteredWishes" :key="w.id">
            <td :data-label="bt('priority')">
              <span class="bhq-pill" :class="{ high: w.priority === 'High', medium: w.priority === 'Medium', low: w.priority === 'Low' }">{{ w.priority }}</span>
            </td>
            <td :data-label="bt('wishName')">
              <strong>{{ w.name }}</strong>
              <div v-if="w.category" style="font-size: 11px; color: var(--bhq-muted);">{{ w.category }}</div>
              <a v-if="safeUrl(w.link)" :href="safeUrl(w.link)" target="_blank" rel="noopener noreferrer" class="bhq-text-link" style="font-size: 11px;">
                {{ bt('officialLink') }}
              </a>
            </td>
            <td :data-label="bt('concertCity')">{{ w.city || '—' }}</td>
            <td :data-label="bt('preferredDate')">{{ wishWindowLabel(w) || '—' }}</td>
            <td :data-label="bt('wishPerson')">
              <div>{{ w.person || '—' }}</div>
              <div v-if="w.email" style="font-size: 11px; color: var(--bhq-muted);">{{ w.email }}</div>
            </td>
            <td :data-label="bt('stage')"><span class="bhq-pill">{{ w.stage || 'Wishlist' }}</span></td>
            <td :data-label="bt('contacted')">{{ w.contacted ? '✓' : '—' }}</td>
            <td :data-label="bt('booked')">{{ w.booked ? '✓' : '—' }}</td>
            <td><button type="button" class="bhq-btn bhq-btn-sm" @click="openWishEdit(w)">{{ bt('edit') }}</button></td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Leads Table -->
    <div v-else class="bhq-table-wrap">
      <table class="bhq-table">
        <thead>
          <tr>
            <th>{{ bt('leadName') }}</th>
            <th>{{ bt('windowDates') }}</th>
            <th>{{ bt('concertCity') }}</th>
            <th>{{ bt('deadline') }}</th>
            <th>{{ bt('stage') }}</th>
            <th>{{ bt('followup') }}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="filteredLeads.length === 0">
            <td colspan="7" style="text-align: center; color: var(--bhq-muted);">{{ bt('noResults') }}</td>
          </tr>
          <tr v-for="l in filteredLeads" :key="l.id">
            <td :data-label="bt('leadName')">
              <strong>{{ l.name }}</strong>
              <div v-if="safeUrl(l.link)">
                <a :href="safeUrl(l.link)" target="_blank" rel="noopener noreferrer" class="bhq-text-link" style="font-size: 11px;">
                  {{ bt('officialLink') }}
                </a>
              </div>
            </td>
            <td :data-label="bt('windowDates')">{{ l.dates || '—' }}</td>
            <td :data-label="bt('concertCity')">{{ l.city || '—' }}</td>
            <td :data-label="bt('deadline')">{{ l.deadline || '—' }}</td>
            <td :data-label="bt('stage')"><span class="bhq-pill">{{ l.stage || 'Target' }}</span></td>
            <td :data-label="bt('followup')">{{ l.followup || '—' }}</td>
            <td><button type="button" class="bhq-btn bhq-btn-sm" @click="openLeadEdit(l)">{{ bt('edit') }}</button></td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Wish Modal -->
    <div v-if="wishModalOpen" class="bhq-modal-scrim" @click.self="wishModalOpen = false">
      <div class="bhq-modal" role="dialog" aria-modal="true">
        <div class="bhq-modal-head">
          <div>
            <small>{{ editingWishId ? bt('editRecord') : bt('createRecord') }}</small>
            <h2>{{ editingWishId ? bt('edit') : bt('addWish') }}</h2>
          </div>
          <button type="button" class="bhq-close-btn" :aria-label="bt('close')" @click="wishModalOpen = false">×</button>
        </div>
        <form @submit.prevent="saveWish">
          <div class="bhq-modal-body">
            <ConflictBanner :visible="Boolean(conflictLatest)" @load-latest="applyWishConflict" @cancel-edit="wishModalOpen = false" />
            <div class="bhq-field-grid">
              <div class="bhq-field">
                <label>{{ bt('priority') }}</label>
                <select v-model="wishForm.priority" class="bhq-select">
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>
              <div class="bhq-field">
                <label>{{ bt('category') }}</label>
                <input v-model="wishForm.category" list="wish-category-presets" class="bhq-input" />
                <datalist id="wish-category-presets">
                  <option value="Festival" />
                  <option value="Club / Venue" />
                  <option value="Concert Hall" />
                  <option value="Theatre / Cultural Center" />
                </datalist>
              </div>
              <div class="bhq-field span-2">
                <label>{{ bt('name') }}</label>
                <input v-model="wishForm.name" type="text" class="bhq-input" required />
              </div>
              <div class="bhq-field">
                <label>{{ bt('concertCity') }}</label>
                <input v-model="wishForm.city" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label for="wish-window">{{ bt('windowLabel') }}</label>
                <input id="wish-window" v-model="wishForm.windowLabel" type="text" class="bhq-input" placeholder="2027 · 17–18 Jul" />
                <small v-if="wishWindowLabel(wishForm) !== (wishForm.windowLabel || '').trim()">{{ bt('wishSourceYear') }}</small>
              </div>
              <div class="bhq-field">
                <label>{{ bt('person') }}</label>
                <input v-model="wishForm.person" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label>{{ bt('email') }}</label>
                <input v-model="wishForm.email" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label>{{ bt('stage') }}</label>
                <input v-model="wishForm.stage" list="wish-stage-presets" class="bhq-input" />
                <datalist id="wish-stage-presets">
                  <option value="Research" />
                  <option value="To contact" />
                  <option value="Contacted" />
                  <option value="Follow-up" />
                  <option value="Confirmed" />
                </datalist>
              </div>
              <div class="bhq-field span-2">
                <label>{{ bt('link') }}</label>
                <input v-model="wishForm.link" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label>{{ bt('concertNotes') }}</label>
                <textarea v-model="wishForm.notes" rows="3" class="bhq-textarea"></textarea>
              </div>
              <div class="bhq-field span-2" style="flex-direction: row; gap: 16px;">
                <label style="display: inline-flex; align-items: center; gap: 6px;"><input type="checkbox" v-model="wishForm.contacted" /> {{ bt('contacted') }}</label>
                <label style="display: inline-flex; align-items: center; gap: 6px;"><input type="checkbox" v-model="wishForm.booked" /> {{ bt('booked') }}</label>
              </div>
            </div>
          </div>
          <div class="bhq-modal-foot">
            <div>
              <button v-if="editingWishId" type="button" class="bhq-btn bhq-btn-danger" @click="deleteWish">{{ bt('delete') }}</button>
            </div>
            <div style="display: flex; gap: 8px;">
              <button type="button" class="bhq-btn" @click="wishModalOpen = false">{{ bt('cancel') }}</button>
              <button type="submit" class="bhq-btn bhq-btn-primary" :disabled="saving">{{ bt('save') }}</button>
            </div>
          </div>
        </form>
      </div>
    </div>

    <!-- Lead Modal -->
    <div v-if="leadModalOpen" class="bhq-modal-scrim" @click.self="leadModalOpen = false">
      <div class="bhq-modal" role="dialog" aria-modal="true">
        <div class="bhq-modal-head">
          <div>
            <small>{{ editingLeadId ? bt('editRecord') : bt('createRecord') }}</small>
            <h2>{{ editingLeadId ? bt('edit') : bt('addLead') }}</h2>
          </div>
          <button type="button" class="bhq-close-btn" :aria-label="bt('close')" @click="leadModalOpen = false">×</button>
        </div>
        <form @submit.prevent="saveLead">
          <div class="bhq-modal-body">
            <ConflictBanner :visible="Boolean(conflictLatest)" @load-latest="applyLeadConflict" @cancel-edit="leadModalOpen = false" />
            <div class="bhq-field-grid">
              <div class="bhq-field span-2">
                <label>{{ bt('name') }}</label>
                <input v-model="leadForm.name" type="text" class="bhq-input" required />
              </div>
              <div class="bhq-field">
                <label>{{ bt('windowDates') }}</label>
                <input v-model="leadForm.dates" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label>{{ bt('deadline') }}</label>
                <input v-model="leadForm.deadline" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label>{{ bt('stage') }}</label>
                <input v-model="leadForm.stage" list="lead-stage-presets" class="bhq-input" />
                <datalist id="lead-stage-presets">
                  <option value="Watch" />
                  <option value="Apply" />
                  <option value="Applied" />
                  <option value="In talks" />
                  <option value="Booked" />
                </datalist>
              </div>
              <div class="bhq-field">
                <label>{{ bt('concertCity') }}</label>
                <input v-model="leadForm.city" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label>{{ bt('followup') }}</label>
                <input v-model="leadForm.followup" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label>{{ bt('link') }}</label>
                <input v-model="leadForm.link" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label>{{ bt('concertNotes') }}</label>
                <textarea v-model="leadForm.notes" rows="3" class="bhq-textarea"></textarea>
              </div>
            </div>
          </div>
          <div class="bhq-modal-foot">
            <div>
              <button v-if="editingLeadId" type="button" class="bhq-btn bhq-btn-danger" @click="deleteLead">{{ bt('delete') }}</button>
            </div>
            <div style="display: flex; gap: 8px;">
              <button type="button" class="bhq-btn" @click="leadModalOpen = false">{{ bt('cancel') }}</button>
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
import { safeUrl, wishWindowLabel } from '../insightsUtils'

const route = useRoute()
const router = useRouter()
const bookingStore = useBookingStore()
const activeTab = ref('wishes')
const wishes = ref([])
const leads = ref([])
const search = ref('')
const priorityFilter = ref('')
const stageFilter = ref('')
const saving = ref(false)
const conflictLatest = ref(null)

const availableStages = computed(() => {
  const source = activeTab.value === 'wishes' ? wishes.value : leads.value
  return [...new Set(source.map((item) => item.stage).filter(Boolean))].sort((a, b) => a.localeCompare(b))
})

watch(activeTab, () => {
  stageFilter.value = ''
})

const wishModalOpen = ref(false)
const editingWishId = ref(null)
const wishForm = ref({})

const leadModalOpen = ref(false)
const editingLeadId = ref(null)
const leadForm = ref({})

const filteredWishes = computed(() => {
  const q = search.value.trim().toLowerCase()
  return wishes.value.filter((w) => {
    if (priorityFilter.value && w.priority !== priorityFilter.value) return false
    if (stageFilter.value && w.stage !== stageFilter.value) return false
    if (!q) return true
    return [w.name, w.category, w.city, w.stage, w.person, w.email, wishWindowLabel(w), w.notes].some((v) => String(v || '').toLowerCase().includes(q))
  })
})

const filteredLeads = computed(() => {
  const q = search.value.trim().toLowerCase()
  return leads.value.filter((l) => {
    if (stageFilter.value && l.stage !== stageFilter.value) return false
    if (!q) return true
    return [l.name, l.dates, l.deadline, l.stage, l.city, l.followup, l.notes].some((v) => String(v || '').toLowerCase().includes(q))
  })
})

async function loadAll() {
  try {
    const [wRes, lRes] = await Promise.all([
      apiClient.get('/booking/wishes', { handleErrorLocally: true }),
      apiClient.get('/booking/leads', { handleErrorLocally: true })
    ])
    wishes.value = wRes.data?.data || []
    leads.value = lRes.data?.data || []
  } catch {
    wishes.value = []
    leads.value = []
  }
}

function openWishCreate() {
  editingWishId.value = null
  conflictLatest.value = null
  wishForm.value = { priority: 'Medium', name: '', category: '', city: '', windowLabel: '', person: '', email: '', stage: '', contacted: false, booked: false, notes: '', link: '', version: null }
  wishModalOpen.value = true
}

function openWishEdit(w) {
  editingWishId.value = w.id
  conflictLatest.value = null
  wishForm.value = { ...w }
  wishModalOpen.value = true
}

function applyWishConflict() {
  if (!conflictLatest.value) return
  wishForm.value = { ...conflictLatest.value }
  conflictLatest.value = null
}

async function saveWish() {
  saving.value = true
  conflictLatest.value = null
  try {
    if (editingWishId.value) {
      await apiClient.put(`/booking/wishes/${editingWishId.value}`, wishForm.value, { handleErrorLocally: true })
    } else {
      await apiClient.post('/booking/wishes', wishForm.value, { handleErrorLocally: true })
    }
    await loadAll()
    bookingStore.showToast('Saved')
    wishModalOpen.value = false
  } catch (err) {
    if (err.response?.status === 409 && err.response?.data?.data) conflictLatest.value = err.response.data.data
    else bookingStore.showToast(err.response?.data?.error?.message || 'Save failed')
  } finally {
    saving.value = false
  }
}

async function deleteWish() {
  saving.value = true
  try {
    await apiClient.delete(`/booking/wishes/${editingWishId.value}`, { params: { version: wishForm.value.version }, handleErrorLocally: true })
    await loadAll()
    wishModalOpen.value = false
  } catch (err) {
    if (err.response?.status === 409 && err.response?.data?.data) conflictLatest.value = err.response.data.data
  } finally {
    saving.value = false
  }
}

function openLeadCreate() {
  editingLeadId.value = null
  conflictLatest.value = null
  leadForm.value = { name: '', dates: '', deadline: '', stage: '', city: '', notes: '', followup: '', link: '', version: null }
  leadModalOpen.value = true
}

function openLeadEdit(l) {
  editingLeadId.value = l.id
  conflictLatest.value = null
  leadForm.value = { ...l }
  leadModalOpen.value = true
}

function applyLeadConflict() {
  if (!conflictLatest.value) return
  leadForm.value = { ...conflictLatest.value }
  conflictLatest.value = null
}

async function saveLead() {
  saving.value = true
  conflictLatest.value = null
  try {
    if (editingLeadId.value) {
      await apiClient.put(`/booking/leads/${editingLeadId.value}`, leadForm.value, { handleErrorLocally: true })
    } else {
      await apiClient.post('/booking/leads', leadForm.value, { handleErrorLocally: true })
    }
    await loadAll()
    bookingStore.showToast('Saved')
    leadModalOpen.value = false
  } catch (err) {
    if (err.response?.status === 409 && err.response?.data?.data) conflictLatest.value = err.response.data.data
    else bookingStore.showToast(err.response?.data?.error?.message || 'Save failed')
  } finally {
    saving.value = false
  }
}

async function deleteLead() {
  saving.value = true
  try {
    await apiClient.delete(`/booking/leads/${editingLeadId.value}`, { params: { version: leadForm.value.version }, handleErrorLocally: true })
    await loadAll()
    leadModalOpen.value = false
  } catch (err) {
    if (err.response?.status === 409 && err.response?.data?.data) conflictLatest.value = err.response.data.data
  } finally {
    saving.value = false
  }
}

function checkQueryOpen() {
  if (route.query.new === 'wish') {
    activeTab.value = 'wishes'
    openWishCreate()
    router.replace({ path: route.path })
  } else if (route.query.edit) {
    const wish = wishes.value.find(item => String(item.id) === route.query.edit)
    if (wish) openWishEdit(wish)
    router.replace({ path: route.path })
  } else if (route.query.new === 'lead') {
    activeTab.value = 'leads'
    openLeadCreate()
    router.replace({ path: route.path })
  }
}

watch(() => route.query, checkQueryOpen)
onMounted(async () => {
  await loadAll()
  checkQueryOpen()
})
</script>
