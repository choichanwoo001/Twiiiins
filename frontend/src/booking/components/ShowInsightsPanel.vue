<template>
  <section class="bhq-panel bhq-insights-panel" aria-labelledby="bhq-insights-title" data-testid="insights-panel">
    <div class="bhq-insights-head">
      <h2 id="bhq-insights-title">
        {{ bt('insightsTitle') }}
        <small v-if="selectedYear !== 'all' && filteredArchive.length">
          · {{ bt(filteredArchive.length === 1 ? 'oneShow' : 'manyShows').replace('{n}', filteredArchive.length) }}
        </small>
      </h2>
      <label v-if="archive.length" class="bhq-insights-year">
        <span>{{ bt('yearLabel') }}</span>
        <select v-model="selectedYear" class="bhq-select" data-testid="insights-year-select">
          <option value="all">{{ bt('allRecordedYears') }}</option>
          <option v-for="y in availableYears" :key="y" :value="y">{{ y }}</option>
        </select>
      </label>
    </div>

    <p v-if="!filteredArchive.length" class="bhq-insights-empty">{{ bt('insightsEmpty') }}</p>
    <template v-else>
      <div class="bhq-insights-grid">
        <div v-for="group in groups" :key="group.title" class="bhq-insight-card">
          <div class="bhq-insight-card-head">
            <h3>{{ bt(group.title) }}</h3>
            <span>{{ group.count }}</span>
          </div>
          <div v-for="bar in group.bars" :key="bar.label" class="bhq-insight-line">
            <div class="bhq-insight-label">
              <span>{{ bar.label }}</span>
              <strong>{{ bar.count }}</strong>
            </div>
            <div class="bhq-insight-track">
              <div class="bhq-insight-fill" :style="{ width: bar.pct + '%' }"></div>
            </div>
          </div>
        </div>
      </div>

      <p class="bhq-insights-note">{{ bt('insightsNote') }}</p>
    </template>
  </section>
</template>

<script setup>
import { ref, computed } from 'vue'
import { bt } from '../i18n'
import {
  getPerformedArchive,
  groupShows,
  buildInsightBars,
  inferCountry,
  inferCity,
  inferShowType
} from '../insightsUtils'

const props = defineProps({
  concerts: {
    type: Array,
    default: () => []
  }
})

const selectedYear = ref('all')

const archive = computed(() => getPerformedArchive(props.concerts))

const availableYears = computed(() =>
  [...new Set(archive.value.map((r) => String(r.date).slice(0, 4)))].sort((a, b) => b.localeCompare(a))
)

const filteredArchive = computed(() => {
  if (selectedYear.value === 'all') return archive.value
  return archive.value.filter((r) => String(r.date).startsWith(String(selectedYear.value)))
})

const countryGroups = computed(() => groupShows(filteredArchive.value, inferCountry))
const cityGroups = computed(() => groupShows(filteredArchive.value, inferCity))
const typeGroups = computed(() => groupShows(filteredArchive.value, inferShowType))

const namedCityCount = computed(
  () => cityGroups.value.filter((g) => g.label !== 'City not specified').length
)

const groups = computed(() => {
  const bars = (items, limit) => buildInsightBars(items, filteredArchive.value.length, limit, bt('insightsOther'))
  return [
    { title: 'insightsCountries', count: countryGroups.value.length, bars: bars(countryGroups.value, 6) },
    { title: 'insightsCities', count: namedCityCount.value, bars: bars(cityGroups.value, 7) },
    { title: 'insightsShowTypes', count: typeGroups.value.length, bars: bars(typeGroups.value, 7) }
  ]
})
</script>
