<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <div class="bhq-eyebrow">{{ bt('pageEyebrow') }}</div>
        <h1>{{ bt('wishesTitle') }}</h1>
        <p>{{ bt('wishesSubtitle') }}</p>
      </div>
      <div class="bhq-head-actions">
        <button v-if="activeTab === 'wishes'" type="button" class="bhq-btn bhq-btn-primary" @click="wishEditor.open()" data-testid="add-wish-btn">
          ＋ {{ bt('addWish') }}
        </button>
        <button v-else type="button" class="bhq-btn bhq-btn-primary" @click="leadEditor.open()" data-testid="add-lead-btn">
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
            <td><button type="button" class="bhq-btn bhq-btn-sm" @click="wishEditor.open(w)">{{ bt('edit') }}</button></td>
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
            <td><button type="button" class="bhq-btn bhq-btn-sm" @click="leadEditor.open(l)">{{ bt('edit') }}</button></td>
          </tr>
        </tbody>
      </table>
    </div>

    <PrivateRecordEditor ref="wishEditor" resource="wishes" :create-title="bt('addWish')"
      :defaults="newWish" :reload="reload" v-slot="{ form }">
      <div class="bhq-field">
        <label>{{ bt('priority') }}</label>
        <select v-model="form.priority" class="bhq-select">
          <option value="High">High</option>
          <option value="Medium">Medium</option>
          <option value="Low">Low</option>
        </select>
      </div>
      <div class="bhq-field">
        <label>{{ bt('category') }}</label>
        <input v-model="form.category" list="wish-category-presets" class="bhq-input" />
        <datalist id="wish-category-presets">
          <option value="Festival" />
          <option value="Club / Venue" />
          <option value="Concert Hall" />
          <option value="Theatre / Cultural Center" />
        </datalist>
      </div>
      <div class="bhq-field span-2">
        <label>{{ bt('name') }}</label>
        <input v-model="form.name" type="text" class="bhq-input" required />
      </div>
      <div class="bhq-field">
        <label>{{ bt('concertCity') }}</label>
        <input v-model="form.city" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field">
        <label for="wish-window">{{ bt('windowLabel') }}</label>
        <input id="wish-window" v-model="form.windowLabel" type="text" class="bhq-input" placeholder="2027 · 17–18 Jul" />
        <small v-if="wishWindowLabel(form) !== (form.windowLabel || '').trim()">{{ bt('wishSourceYear') }}</small>
      </div>
      <div class="bhq-field">
        <label>{{ bt('person') }}</label>
        <input v-model="form.person" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field">
        <label>{{ bt('email') }}</label>
        <input v-model="form.email" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field span-2">
        <label>{{ bt('stage') }}</label>
        <input v-model="form.stage" list="wish-stage-presets" class="bhq-input" />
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
        <input v-model="form.link" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field span-2">
        <label>{{ bt('concertNotes') }}</label>
        <textarea v-model="form.notes" rows="3" class="bhq-textarea"></textarea>
      </div>
      <div class="bhq-field span-2" style="flex-direction: row; gap: 16px;">
        <label style="display: inline-flex; align-items: center; gap: 6px;"><input type="checkbox" v-model="form.contacted" /> {{ bt('contacted') }}</label>
        <label style="display: inline-flex; align-items: center; gap: 6px;"><input type="checkbox" v-model="form.booked" /> {{ bt('booked') }}</label>
      </div>
    </PrivateRecordEditor>

    <PrivateRecordEditor ref="leadEditor" resource="leads" :create-title="bt('addLead')"
      :defaults="newLead" :reload="reload" v-slot="{ form }">
      <div class="bhq-field span-2">
        <label>{{ bt('name') }}</label>
        <input v-model="form.name" type="text" class="bhq-input" required />
      </div>
      <div class="bhq-field">
        <label>{{ bt('windowDates') }}</label>
        <input v-model="form.dates" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field">
        <label>{{ bt('deadline') }}</label>
        <input v-model="form.deadline" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field">
        <label>{{ bt('stage') }}</label>
        <input v-model="form.stage" list="lead-stage-presets" class="bhq-input" />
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
        <input v-model="form.city" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field span-2">
        <label>{{ bt('followup') }}</label>
        <input v-model="form.followup" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field span-2">
        <label>{{ bt('link') }}</label>
        <input v-model="form.link" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field span-2">
        <label>{{ bt('concertNotes') }}</label>
        <textarea v-model="form.notes" rows="3" class="bhq-textarea"></textarea>
      </div>
    </PrivateRecordEditor>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePrivateLists } from '../usePrivateLists'
import { bt } from '../i18n'
import PrivateRecordEditor from '../components/PrivateRecordEditor.vue'
import { safeUrl, wishWindowLabel } from '../insightsUtils'

const route = useRoute()
const router = useRouter()
const wishEditor = ref(null)
const newWish = {
  priority: 'Medium', name: '', category: '', city: '',
  windowLabel: '', person: '', email: '', stage: '', contacted: false, booked: false, notes: '', link: ''
}
const leadEditor = ref(null)
const newLead = { name: '', dates: '', deadline: '', stage: '', city: '', notes: '', followup: '', link: '' }
const activeTab = ref('wishes')
const { wishes, leads, reload } = usePrivateLists('wishes', 'leads')
const search = ref('')
const priorityFilter = ref('')
const stageFilter = ref('')

const availableStages = computed(() => {
  const source = activeTab.value === 'wishes' ? wishes.value : leads.value
  return [...new Set(source.map((item) => item.stage).filter(Boolean))].sort((a, b) => a.localeCompare(b))
})

watch(activeTab, () => {
  stageFilter.value = ''
})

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

function checkQueryOpen() {
  if (route.query.new === 'wish') {
    activeTab.value = 'wishes'
    wishEditor.value.open()
    router.replace({ path: route.path })
  } else if (route.query.edit) {
    const wish = wishes.value.find(item => String(item.id) === route.query.edit)
    if (wish) wishEditor.value.open(wish)
    router.replace({ path: route.path })
  } else if (route.query.new === 'lead') {
    activeTab.value = 'leads'
    leadEditor.value.open()
    router.replace({ path: route.path })
  }
}

watch(() => route.query, checkQueryOpen)
onMounted(async () => {
  await reload()
  if (wishEditor.value) checkQueryOpen()
})
</script>
