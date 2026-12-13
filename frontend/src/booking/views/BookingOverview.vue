<template>
  <div>
    <ScheduleStatus inline />

    <header class="bhq-hero-band" data-testid="overview-hero">
      <div class="bhq-hero-lines" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <h1>{{ bt('heroTitle1') }}<br />{{ bt('heroTitle2') }}</h1>
      <div class="bhq-head-actions">
        <router-link to="/team/booking/calendar" class="bhq-btn">{{ bt('viewCalendar') }}</router-link>
        <router-link v-if="!locked" :to="{ path: '/team/booking/concerts', query: { new: '1' } }" class="bhq-btn bhq-btn-primary">
          ＋ {{ bt('addShow') }}
        </router-link>
      </div>
    </header>

    <template v-if="data">
      <!-- Core Planning KPI Stats (4 cards, first highlighted) -->
      <div class="bhq-stats-grid" data-testid="overview-stats">
        <div class="bhq-stat-card highlight">
          <span>{{ bt('showsPlayed') }}</span>
          <strong>{{ data.completedTwiiiinsCount ?? data.totalConcerts }}</strong>
        </div>
        <div class="bhq-stat-card">
          <span>{{ bt('showsInYear').replace('{year}', data.currentYear || new Date().getFullYear()) }}</span>
          <strong>{{ data.currentYearShowsCount ?? 0 }}</strong>
        </div>
        <div class="bhq-stat-card">
          <span>{{ bt('upcomingConfirmed') }}</span>
          <strong>{{ data.upcomingConfirmedCount ?? (data.upcomingConcerts || []).length }}</strong>
        </div>
        <div class="bhq-stat-card">
          <span>{{ bt('availableInYear').replace('{year}', year) }}</span>
          <strong>{{ data.openDays }}</strong>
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
            <div v-for="row in yearlyRows" :key="row.year" class="bhq-bar-row bhq-year-bar-row">
              <span>{{ row.year }}</span>
              <div class="bhq-bar-track">
                <div class="bhq-bar-fill" :style="{ width: row.pct + '%' }"></div>
              </div>
              <small>{{ bt(row.count === 1 ? 'oneShow' : 'manyShows').replace('{n}', row.count) }}</small>
            </div>
          </div>
          <p v-if="data.completedTheatreCount" class="bhq-theatre-count">
            {{ bt('theatreSeparate') }}: {{ data.completedTheatreCount }}
          </p>
          <p v-if="(data.needsReviewConcerts || []).length > 0" class="bhq-review-note">
            ⚑ {{ data.needsReviewConcerts.length }} {{ bt('reviewExcludedPrefix') }}:
            {{ data.needsReviewConcerts.map((c) => c.title).join(', ') }}
          </p>
        </section>

        <section class="bhq-panel">
          <div class="bhq-panel-head">
            <h2>{{ bt('upcomingAgenda') }}</h2>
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
              <router-link :to="{ path: '/team/booking/concerts', query: { edit: c.id } }" class="bhq-btn bhq-btn-sm" :aria-label="bt('edit')">↗</router-link>
            </li>
          </ul>
        </section>
      </div>

      <ShowInsightsPanel :concerts="concerts" />

      <!-- Monthly Availability & Admin-only Next Booking Targets -->
      <div class="bhq-main-grid">
        <section class="bhq-panel">
          <div class="bhq-panel-head">
            <h2>{{ bt('availableInYear').replace('{year}', year) }}</h2>
            <router-link :to="{ path: '/team/booking/calendar', query: { day: year + '-01-01', availability: '1' } }" class="bhq-text-link">{{ bt('openCalendarLink') }}</router-link>
          </div>
          <div class="bhq-bars">
            <div v-for="m in data.monthlyAvailability || []" :key="m.month" class="bhq-bar-row">
              <span>{{ monthLabel(m.month) }}</span>
              <div class="bhq-bar-track">
                <div class="bhq-bar-fill" :style="{ width: (m.open / daysInMonth(year, m.month)) * 100 + '%' }"></div>
              </div>
              <small>{{ m.open }} {{ bt('daysUnit') }}</small>
            </div>
          </div>
        </section>

        <section v-if="data.topWishes" class="bhq-panel" data-testid="overview-top-wishes">
          <div class="bhq-panel-head">
            <h2>{{ bt('nextBookingTargets') }}</h2>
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
              <router-link :to="{ path: '/team/booking/wishes', query: { edit: w.id } }" class="bhq-btn bhq-btn-sm" :aria-label="bt('edit')">↗</router-link>
            </div>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<script setup>
import ScheduleStatus from '../components/ScheduleStatus.vue'
import { computed } from 'vue'
import { readSchedule, useScheduleRefresh } from '../useScheduleRefresh'
import { bt, bookingLang } from '../i18n'
import { daysInMonth } from '../calendarUtils'
import ShowInsightsPanel from '../components/ShowInsightsPanel.vue'
import { formatDateTile, getPerformedArchive } from '../insightsUtils'

const year = 2027

function monthLabel(month) {
  return new Date(year, month - 1).toLocaleString(bookingLang.value, { month: 'short' })
}

const { snapshot, locked } = useScheduleRefresh(async () => {
  const [overview, concerts] = await Promise.all([
    readSchedule('overview', { year }),
    readSchedule('concerts')
  ])
  return { overview, concerts }
})
const data = computed(() => snapshot.value?.overview)
const concerts = computed(() => snapshot.value?.concerts || [])

const yearlyRows = computed(() => {
  // The server's byYear includes future shows, theatre and unverified dates.
  const archive = getPerformedArchive(concerts.value, new Date().toISOString().slice(0, 10))
  const counts = new Map()
  for (const show of archive) {
    const y = Number(show.date.slice(0, 4))
    counts.set(y, (counts.get(y) || 0) + 1)
  }
  const first = Math.min(2023, ...counts.keys())
  const last = data.value?.currentYear || new Date().getFullYear()
  const max = Math.max(1, ...counts.values())
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const year = first + i
    const count = counts.get(year) || 0
    return { year, count, pct: 100 * count / max }
  })
})
</script>
