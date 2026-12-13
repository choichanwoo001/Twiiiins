<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <div class="bhq-eyebrow">{{ bt('pageEyebrow') }}</div>
        <h1>{{ bt('concertsTitle') }}</h1>
        <p>{{ bt('concertsSubtitle') }}</p>
      </div>
      <div class="bhq-head-actions">
        <button type="button" class="bhq-btn bhq-btn-primary" :disabled="locked" @click="editor.openCreate()" data-testid="add-concert-btn">
          ＋ {{ bt('addShowShort') }}
        </button>
      </div>
    </div>
    <ScheduleStatus inline />

    <!-- Show History Insights -->
    <ShowInsightsPanel v-if="snapshot" :concerts="items" />

    <!-- Archive Metrics Strip -->
    <div v-if="snapshot" class="bhq-history-metrics">
      <strong>{{ completedTwiiiinsCount }}</strong><span>{{ bt('recordedShowsMetric') }}</span>
      <strong>{{ completedTheatreCount }}</strong><span>{{ bt('theatreShowsMetric') }}</span>
    </div>

    <div v-if="snapshot" class="bhq-filterbar">
      <div class="bhq-searchbox"><input v-model="search" type="search" class="bhq-input" :placeholder="bt('searchConcerts')" /></div>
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

    <div v-if="snapshot" class="bhq-table-wrap">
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
              <button type="button" class="bhq-btn bhq-btn-sm" :disabled="locked" @click="editor.openEdit(item)">{{ bt('edit') }}</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <ScheduleStatus v-if="!locked" />

    <ConcertEditor ref="editor" :items="items" @saved="load" @refresh="load" />
  </div>
</template>

<script setup>
import ScheduleStatus from '../components/ScheduleStatus.vue'
import { ref, computed, watch } from 'vue'
import { readSchedule, useScheduleRefresh } from '../useScheduleRefresh'
import { useRoute, useRouter } from 'vue-router'
import { bt } from '../i18n'
import ConcertEditor from '../components/ConcertEditor.vue'
import ShowInsightsPanel from '../components/ShowInsightsPanel.vue'
import {
  CONCERT_KIND_OPTIONS,
  inferShowType,
  isPastConcert,
  todayIso
} from '../insightsUtils'

const route = useRoute()
const router = useRouter()
const editor = ref(null)

const { snapshot, locked, refresh: load } = useScheduleRefresh(() => readSchedule('concerts'))
const items = computed(() => snapshot.value || [])
const search = ref('')
const yearFilter = ref('all')
const kindFilter = ref('')
const reviewOnly = ref(false)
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

function checkQueryOpen() {
  if (route.query.new === '1') {
    const prefillDate = typeof route.query.date === 'string' ? route.query.date : ''
    editor.value.openCreate(prefillDate)
    router.replace({ path: route.path })
  } else if (route.query.edit) {
    const concert = items.value.find(item => String(item.id) === route.query.edit)
    if (concert) editor.value.openEdit(concert)
    router.replace({ path: route.path })
  }
}

watch([() => route.query, locked], () => {
  if (!locked.value) checkQueryOpen()
}, { flush: 'post' })
</script>
