<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <p class="bhq-eyebrow">TWIIIINS BOOKING HQ</p>
        <h1>{{ bt('overviewTitle') }}</h1>
        <p>{{ bt('overviewSubtitle') }}</p>
      </div>
      <div class="bhq-head-actions">
        <button type="button" class="bhq-btn" @click="year--">« {{ year - 1 }}</button>
        <strong style="min-width: 60px; text-align: center;">{{ year }}</strong>
        <button type="button" class="bhq-btn" @click="year++">{{ year + 1 }} »</button>
      </div>
    </div>

    <div v-if="loading" class="bhq-panel">{{ bt('loading') }}</div>

    <template v-else-if="data">
      <!-- Core Planning Stats -->
      <div class="bhq-stats-grid" data-testid="overview-stats">
        <div class="bhq-stat-card">
          <span>{{ bt('totalConcerts') }}</span>
          <strong>{{ data.totalConcerts }}</strong>
        </div>
        <div class="bhq-stat-card">
          <span>{{ bt('openDays') }} ({{ year }})</span>
          <strong>{{ data.openDays }}</strong>
        </div>
        <div class="bhq-stat-card">
          <span>{{ bt('fixedDays') }} ({{ year }})</span>
          <strong>{{ data.fixedDays }}</strong>
        </div>
        <div class="bhq-stat-card">
          <span>{{ bt('tourWindowsCount') }}</span>
          <strong>{{ data.tourWindowsCount }}</strong>
        </div>
      </div>

      <!-- Admin-only Private Pipeline Stats (never sent to BOOKING) -->
      <div v-if="data.privatePipeline" class="bhq-stats-grid" data-testid="overview-private-stats">
        <div class="bhq-stat-card">
          <span>{{ bt('wishConcertsCount') }}</span>
          <strong>{{ data.privatePipeline.wishConcertsCount }}</strong>
        </div>
        <div class="bhq-stat-card">
          <span>{{ bt('festivalLeadsCount') }}</span>
          <strong>{{ data.privatePipeline.festivalLeadsCount }}</strong>
        </div>
        <div class="bhq-stat-card">
          <span>{{ bt('venuesCount') }}</span>
          <strong>{{ data.privatePipeline.venuesCount }}</strong>
        </div>
        <div class="bhq-stat-card">
          <span>{{ bt('contactsCount') }}</span>
          <strong>{{ data.privatePipeline.contactsCount }}</strong>
        </div>
      </div>

      <!-- Monthly Availability Bars -->
      <div class="bhq-panel">
        <h2 style="margin: 0 0 14px; font-size: 16px;">{{ bt('monthlyAvailability') }} ({{ year }})</h2>
        <div style="display: grid; gap: 8px;">
          <div
            v-for="m in data.monthlyAvailability || []"
            :key="m.month"
            style="display: grid; grid-template-columns: 44px minmax(0, 1fr) 72px; gap: 8px; align-items: center; font-size: 12px;"
          >
            <strong>{{ String(m.month).padStart(2, '0') }}</strong>
            <div style="height: 10px; background: #f2edea; border-radius: 2px; overflow: hidden; display: flex;">
              <div :style="{ width: Math.min(100, (m.open / 31) * 100) + '%', background: '#943c32' }"></div>
              <div :style="{ width: Math.min(100, (m.fixed / 31) * 100) + '%', background: '#151515' }"></div>
              <div :style="{ width: Math.min(100, (m.hold / 31) * 100) + '%', background: '#d4a65a' }"></div>
            </div>
            <span style="text-align: right; color: var(--bhq-muted);">{{ m.open }}O / {{ m.fixed }}F</span>
          </div>
        </div>
      </div>

      <!-- Breakdown Grid -->
      <div class="bhq-field-grid">
        <div class="bhq-panel">
          <h2 style="margin: 0 0 12px; font-size: 16px;">{{ bt('byYear') }} &amp; {{ bt('byKind') }}</h2>
          <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px;">
            <span v-for="(cnt, k) in data.byKind || {}" :key="k" class="bhq-pill">{{ k }}: {{ cnt }}</span>
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 8px;">
            <span v-for="(cnt, y) in data.byYear || {}" :key="y" class="bhq-pill">{{ y }}: {{ cnt }}</span>
          </div>
        </div>

        <div class="bhq-panel">
          <h2 style="margin: 0 0 12px; font-size: 16px;">{{ bt('byCity') }} / {{ bt('byCountry') }}</h2>
          <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px;">
            <span v-for="c in data.byCountry || []" :key="c.label" class="bhq-pill">{{ c.label }} ({{ c.count }})</span>
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 6px;">
            <span v-for="c in data.byCity || []" :key="c.label" class="bhq-pill">{{ c.label }} ({{ c.count }})</span>
          </div>
        </div>
      </div>

      <!-- Upcoming Concerts -->
      <div class="bhq-panel">
        <h2 style="margin: 0 0 12px; font-size: 16px;">{{ bt('upcomingAgenda') }}</h2>
        <div v-if="!(data.upcomingConcerts || []).length" style="color: var(--bhq-muted); font-size: 13px;">
          {{ bt('noResults') }}
        </div>
        <div v-else class="bhq-table-wrap">
          <table class="bhq-table">
            <thead>
              <tr>
                <th>{{ bt('concertDate') }}</th>
                <th>{{ bt('concertTitle') }}</th>
                <th>{{ bt('concertCity') }}</th>
                <th>{{ bt('concertKind') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in data.upcomingConcerts" :key="c.id">
                <td :data-label="bt('concertDate')"><strong>{{ c.date }}</strong></td>
                <td :data-label="bt('concertTitle')">{{ c.title }}</td>
                <td :data-label="bt('concertCity')">{{ c.city || '—' }}</td>
                <td :data-label="bt('concertKind')"><span class="bhq-pill">{{ c.kind }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, onMounted, watch } from 'vue'
import apiClient from '../../api/axios'
import { bt } from '../i18n'

const year = ref(2027)
const loading = ref(true)
const data = ref(null)

async function load() {
  loading.value = true
  try {
    const res = await apiClient.get('/booking/overview', { params: { year: year.value }, handleErrorLocally: true })
    data.value = res.data?.data || null
  } catch {
    data.value = null
  } finally {
    loading.value = false
  }
}

watch(year, load)
onMounted(load)
</script>
