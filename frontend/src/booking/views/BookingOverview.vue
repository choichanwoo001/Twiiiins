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
        <strong style="min-width: 56px; text-align: center;">{{ year }}</strong>
        <button type="button" class="bhq-btn" @click="year++">{{ year + 1 }} »</button>
        <router-link to="/team/booking/calendar" class="bhq-btn">{{ bt('viewCalendar') }}</router-link>
      </div>
    </div>

    <!-- Prototype-matched Hero Band -->
    <section class="bhq-hero-band" data-testid="overview-hero">
      <div class="bhq-hero-lines" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div class="bhq-hero-content">
        <p class="bhq-eyebrow">{{ bt('heroEyebrow') }}</p>
        <h2>{{ bt('heroTitle1') }}<br />{{ bt('heroTitle2') }}</h2>
        <p class="bhq-hero-sub">{{ bt('heroSub') }}</p>
      </div>
      <div class="bhq-hero-action">
        <router-link :to="{ path: '/team/booking/concerts', query: { new: '1' } }" class="bhq-btn bhq-btn-primary">
          ＋ {{ bt('addShow') }}
        </router-link>
      </div>
    </section>

    <div v-if="loading" class="bhq-panel">{{ bt('loading') }}</div>

    <template v-else-if="data">
      <!-- Core Planning KPI Stats (4 cards, first highlighted) -->
      <div class="bhq-stats-grid" data-testid="overview-stats">
        <div class="bhq-stat-card highlight">
          <span>{{ bt('showsPlayed') }}</span>
          <strong>{{ data.completedTwiiiinsCount ?? data.totalConcerts }}</strong>
          <small>{{ bt('showsPlayedSub') }}</small>
        </div>
        <div class="bhq-stat-card">
          <span>{{ bt('showsThisYear') }} {{ data.currentYear || new Date().getFullYear() }}</span>
          <strong>{{ data.currentYearShowsCount ?? 0 }}</strong>
          <small>{{ bt('showsThisYearSub') }}</small>
        </div>
        <div class="bhq-stat-card">
          <span>{{ bt('upcomingConfirmed') }}</span>
          <strong>{{ data.upcomingConfirmedCount ?? (data.upcomingConcerts || []).length }}</strong>
          <small>{{ bt('upcomingConfirmedSub') }}</small>
        </div>
        <div class="bhq-stat-card">
          <span>{{ year }} {{ bt('availableDates') }}</span>
          <strong>{{ data.openDays }}</strong>
          <small>{{ bt('availableDatesSub') }}</small>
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

      <!-- Yearly Shows & Upcoming Confirmed Concerts -->
      <div class="bhq-main-grid">
        <section class="bhq-panel">
          <div class="bhq-panel-head">
            <div>
              <h2>{{ bt('showsByYearTitle') }}</h2>
              <p>{{ bt('showsByYearSub') }}</p>
            </div>
            <router-link to="/team/booking/concerts" class="bhq-text-link">{{ bt('showHistoryLink') }}</router-link>
          </div>
          <div class="bhq-bars">
            <div v-for="row in yearlyRows" :key="row.year" class="bhq-bar-row">
              <strong>{{ row.year }}</strong>
              <div class="bhq-bar-track">
                <div class="bhq-bar-fill" :style="{ width: row.pct + '%' }"></div>
              </div>
              <span style="text-align: right; color: var(--bhq-muted);">{{ row.count }}</span>
            </div>
          </div>
          <div class="bhq-legend">
            <span><i class="bhq-legend-dot"></i>TWIIIINS: {{ data.completedTwiiiinsCount ?? data.totalConcerts }}</span>
            <span><i class="bhq-legend-dot secondary"></i>{{ bt('theatreSeparate') }}: {{ data.completedTheatreCount ?? 0 }}</span>
          </div>
          <p v-if="(data.needsReviewConcerts || []).length > 0" class="bhq-review-note">
            ⚑ {{ data.needsReviewConcerts.length }} {{ bt('reviewExcludedPrefix') }}:
            {{ data.needsReviewConcerts.map((c) => c.title).join(', ') }}
          </p>
        </section>

        <section class="bhq-panel">
          <div class="bhq-panel-head">
            <div>
              <h2>{{ bt('upcomingAgenda') }}</h2>
              <p>{{ bt('upcomingConfirmedSub') }}</p>
            </div>
            <router-link to="/team/booking/concerts" class="bhq-text-link">{{ bt('allConcertsLink') }}</router-link>
          </div>
          <div v-if="!(data.upcomingConcerts || []).length" style="color: var(--bhq-muted); font-size: 13px;">
            {{ bt('noResults') }}
          </div>
          <ul v-else class="bhq-agenda-list">
            <li v-for="c in data.upcomingConcerts" :key="c.id" class="bhq-agenda-item">
              <div class="bhq-date-tile">
                <strong>{{ formatDateTile(c.date).day }}</strong>
                <small>{{ formatDateTile(c.date).month }}</small>
              </div>
              <div class="bhq-agenda-text">
                <strong>{{ c.title }}</strong>
                <span>{{ c.city || '—' }} · {{ formatDateTile(c.date).year }}</span>
              </div>
              <router-link to="/team/booking/concerts" class="bhq-btn bhq-btn-sm">↗</router-link>
            </li>
          </ul>
        </section>
      </div>

      <!-- Show History Insights (YOUR TOUR FOOTPRINT) -->
      <ShowInsightsPanel :concerts="concerts" />

      <!-- Monthly Availability & Admin-only Next Booking Targets -->
      <div class="bhq-main-grid">
        <section class="bhq-panel">
          <div class="bhq-panel-head">
            <div>
              <h2>{{ year }} {{ bt('monthlyAvailability') }}</h2>
              <p>{{ bt('availableDatesSub') }}</p>
            </div>
            <router-link to="/team/booking/calendar" class="bhq-text-link">{{ bt('openCalendarLink') }}</router-link>
          </div>
          <div class="bhq-bars">
            <div v-for="m in data.monthlyAvailability || []" :key="m.month" class="bhq-bar-row">
              <strong>{{ String(m.month).padStart(2, '0') }}</strong>
              <div class="bhq-bar-track">
                <div :style="{ width: Math.min(100, (m.open / 31) * 100) + '%', background: '#943c32' }"></div>
                <div :style="{ width: Math.min(100, (m.fixed / 31) * 100) + '%', background: '#151515' }"></div>
                <div :style="{ width: Math.min(100, (m.hold / 31) * 100) + '%', background: '#d4a65a' }"></div>
              </div>
              <span style="text-align: right; color: var(--bhq-muted);">{{ m.open }}O / {{ m.fixed }}F</span>
            </div>
          </div>
        </section>

        <section v-if="data.topWishes" class="bhq-panel" data-testid="overview-top-wishes">
          <div class="bhq-panel-head">
            <div>
              <h2>{{ bt('nextBookingTargets') }}</h2>
              <p>{{ bt('nextBookingTargetsSub') }}</p>
            </div>
            <router-link to="/team/booking/wishes" class="bhq-text-link">{{ bt('wishListLink') }}</router-link>
          </div>
          <div v-if="data.topWishes.length === 0" style="color: var(--bhq-muted); font-size: 13px;">
            {{ bt('noResults') }}
          </div>
          <div v-else>
            <div v-for="w in data.topWishes" :key="w.id" class="bhq-priority-item">
              <div>
                <strong>{{ w.name }}</strong>
                <small>{{ w.city || '—' }} · {{ w.stage || 'Wishlist' }}</small>
              </div>
              <router-link to="/team/booking/wishes" class="bhq-btn bhq-btn-sm">↗</router-link>
            </div>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import apiClient from '../../api/axios'
import { bt } from '../i18n'
import ShowInsightsPanel from '../components/ShowInsightsPanel.vue'
import { formatDateTile } from '../insightsUtils'

const year = ref(2027)
const loading = ref(true)
const data = ref(null)
const concerts = ref([])

const yearlyRows = computed(() => {
  const map = data.value?.byYear || {}
  const entries = Object.entries(map).sort(([a], [b]) => a.localeCompare(b))
  const max = Math.max(1, ...entries.map(([, cnt]) => Number(cnt) || 0))
  return entries.map(([y, cnt]) => ({
    year: y,
    count: Number(cnt) || 0,
    pct: Math.round((100 * (Number(cnt) || 0)) / max)
  }))
})

async function load() {
  loading.value = true
  try {
    const [overviewRes, concertsRes] = await Promise.all([
      apiClient.get('/booking/overview', { params: { year: year.value }, handleErrorLocally: true }),
      apiClient.get('/booking/concerts', { handleErrorLocally: true }).catch(() => ({ data: { data: [] } }))
    ])
    data.value = overviewRes.data?.data || null
    concerts.value = concertsRes.data?.data || []
  } catch {
    data.value = null
    concerts.value = []
  } finally {
    loading.value = false
  }
}

watch(year, load)
onMounted(load)
</script>
