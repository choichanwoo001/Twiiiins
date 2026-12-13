<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <div class="bhq-eyebrow">{{ bt('pageEyebrow') }}</div>
        <h1>{{ bt('venuesTitle') }}</h1>
        <p>{{ bt('venuesSubtitle') }}</p>
      </div>
      <div class="bhq-head-actions">
        <button type="button" class="bhq-btn bhq-btn-primary" @click="editor.open()" data-testid="add-venue-btn">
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
            <td><button type="button" class="bhq-btn bhq-btn-sm" @click="editor.open(v)">{{ bt('edit') }}</button></td>
          </tr>
        </tbody>
      </table>
    </div>

    <PrivateRecordEditor ref="editor" resource="venues" :create-title="bt('addVenue')"
      :defaults="newVenue" :reload="reload" v-slot="{ form }">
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
    </PrivateRecordEditor>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePrivateLists } from '../usePrivateLists'
import { bt } from '../i18n'
import PrivateRecordEditor from '../components/PrivateRecordEditor.vue'
import { safeUrl } from '../insightsUtils'

const route = useRoute()
const router = useRouter()
const editor = ref(null)
const newVenue = { yearLabel: '', name: '', city: '', previousDate: '', windowLabel: '', outreach: '', source: '' }
const { venues, reload } = usePrivateLists('venues')
const search = ref('')

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return venues.value
  return venues.value.filter((v) =>
    [v.yearLabel, v.name, v.city, v.previousDate, v.windowLabel, v.outreach, v.source].some((x) => String(x || '').toLowerCase().includes(q))
  )
})

function checkQueryOpen() {
  if (route.query.new === '1') {
    editor.value.open()
    router.replace({ path: route.path })
  }
}

watch(() => route.query, checkQueryOpen)
onMounted(() => {
  reload()
  checkQueryOpen()
})
</script>
