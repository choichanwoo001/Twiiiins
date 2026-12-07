<template>
  <section class="bhq-panel bhq-insights-panel" aria-labelledby="bhq-insights-title" data-testid="insights-panel">
    <div class="bhq-insights-head">
      <div>
        <p class="bhq-eyebrow">{{ bt('insightsEyebrow') }}</p>
        <h2 id="bhq-insights-title" class="bhq-insights-title">{{ bt('insightsTitle') }}</h2>
        <p class="bhq-insights-sub">{{ bt('insightsSubtitle') }}</p>
      </div>
      <label class="bhq-insights-year">
        <span>{{ bt('yearLabel') }}</span>
        <select v-model="selectedYear" class="bhq-select" data-testid="insights-year-select">
          <option value="all">{{ bt('allRecordedYears') }}</option>
          <option v-for="y in availableYears" :key="y" :value="y">{{ y }}</option>
        </select>
      </label>
    </div>

    <div class="bhq-insights-total">
      <strong>{{ filteredArchive.length }}</strong>
      <span>{{ bt('insightsShowsInView') }}</span>
      <small>
        {{ countryGroups.length }} {{ bt('insightsCountriesUnit') }} ·
        {{ namedCityCount }} {{ bt('insightsCitiesUnit') }} ·
        {{ typeGroups.length }} {{ bt('insightsTypesUnit') }}
      </small>
    </div>

    <div class="bhq-insights-grid">
      <div class="bhq-insight-card">
        <div class="bhq-insight-card-head">
          <span>01</span>
          <h3>{{ bt('insightsCountries') }}</h3>
        </div>
        <p v-if="countryBars.length === 0" class="bhq-insights-empty">{{ bt('insightsEmpty') }}</p>
        <div v-else class="bhq-insight-bars">
          <div v-for="bar in countryBars" :key="bar.label" class="bhq-insight-line">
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

      <div class="bhq-insight-card">
        <div class="bhq-insight-card-head">
          <span>02</span>
          <h3>{{ bt('insightsCities') }}</h3>
        </div>
        <p v-if="cityBars.length === 0" class="bhq-insights-empty">{{ bt('insightsEmpty') }}</p>
        <div v-else class="bhq-insight-bars">
          <div v-for="bar in cityBars" :key="bar.label" class="bhq-insight-line">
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

      <div class="bhq-insight-card">
        <div class="bhq-insight-card-head">
          <span>03</span>
          <h3>{{ bt('insightsShowTypes') }}</h3>
        </div>
        <p v-if="typeBars.length === 0" class="bhq-insights-empty">{{ bt('insightsEmpty') }}</p>
        <div v-else class="bhq-insight-bars">
          <div v-for="bar in typeBars" :key="bar.label" class="bhq-insight-line">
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
    </div>

    <p class="bhq-insights-note">{{ bt('insightsNote') }}</p>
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

const countryBars = computed(() =>
  buildInsightBars(countryGroups.value, filteredArchive.value.length, 6, bt('insightsOther'))
)
const cityBars = computed(() =>
  buildInsightBars(cityGroups.value, filteredArchive.value.length, 7, bt('insightsOther'))
)
const typeBars = computed(() =>
  buildInsightBars(typeGroups.value, filteredArchive.value.length, 7, bt('insightsOther'))
)
</script>
