<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <div class="bhq-eyebrow">{{ bt('pageEyebrow') }}</div>
        <h1>{{ bt('calendarTitle') }}</h1>
        <p>{{ bt('calendarSubtitle') }}</p>
      </div>
      <div class="bhq-head-actions">
        <div class="bhq-year-controls">
          <button type="button" class="bhq-btn bhq-btn-icon" @click="shiftMonth(-1)" :aria-label="bt('prevMonth')" data-testid="cal-prev-month">‹</button>
          <span class="bhq-month-heading" data-testid="cal-heading" :data-month="monthPrefix">{{ monthLabel }}</span>
          <button type="button" class="bhq-btn bhq-btn-icon" @click="shiftMonth(1)" :aria-label="bt('nextMonth')" data-testid="cal-next-month">›</button>
          <select v-model.number="year" class="bhq-toolbar-select bhq-year-pick" :aria-label="bt('yearLabel')" data-testid="cal-year">
            <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
          </select>
        </div>
        <div class="bhq-toggle" role="group" aria-label="Calendar view">
          <button type="button" :aria-pressed="viewMode === 'month'" :class="{ active: viewMode === 'month' }" @click="viewMode = 'month'" data-testid="cal-view-month">
            {{ bt('viewMonth') }}
          </button>
          <button type="button" :aria-pressed="viewMode === 'list'" :class="{ active: viewMode === 'list' }" @click="viewMode = 'list'" data-testid="cal-view-list">
            {{ bt('viewList') }}
          </button>
        </div>
      </div>
    </div>
    <ScheduleStatus inline />

    <div v-if="snapshot && viewMode === 'month'" class="bhq-calendar-wrap">
      <div class="bhq-cal-grid">
        <div v-for="wd in weekdays" :key="wd" class="bhq-cal-weekday">{{ wd }}</div>
      </div>
      <div class="bhq-cal-grid">
        <button
          v-for="cell in schedule.cells"
          :key="cell.key"
          type="button"
          class="bhq-cal-cell"
          :class="{
            dim: cell.dim,
            'notice-date': !cell.dim && cell.iso === route.query.day,
            'has-history': cell.hasHistory
          }"
          :disabled="cell.dim || locked"
          :data-date="cell.dim ? undefined : cell.iso"
          :aria-label="cell.dim ? undefined : cellLabel(cell)"
          @click="!cell.dim && openDayModal(cell.iso)"
        >
          <template v-if="!cell.dim">
            <span class="bhq-cal-daynum">{{ cell.day }}</span>
            <span
              v-if="cell.shows.length"
              class="bhq-pill"
              :class="cell.shows.some(c => c.needsReview) ? 'review' : 'fixed'"
            >
              {{ showCount(cell.shows.length) }}
            </span>
            <span
              v-if="cell.visibleDay"
              class="bhq-pill"
              :class="statusPillClass(cell.visibleDay.status)"
            >
              {{ gridStatus(cell.visibleDay.status) }}
            </span>
            <span v-if="cell.note" class="bhq-cal-note">
              {{ cell.note }}
            </span>
          </template>
        </button>
      </div>
    </div>
    <div v-if="snapshot" class="bhq-calendar-under">
      <span v-if="viewMode === 'month'">● {{ bt('recordedConcerts') }}</span>
      <label>
        <input v-model="showAvailability" type="checkbox" data-testid="cal-availability" />
        {{ bt('showAvailability') }}
      </label>
      <GoogleCalendar v-if="!bookingStore.isImpersonating" :key="bookingStore.currentUser.username" />
      <button class="bhq-btn" type="button" :disabled="locked" data-testid="range-open"
        @click="rangeOpen = true">{{ bt('rangeTitle') }}</button>
      <router-link v-if="!locked && viewMode === 'month'" :to="{ path: '/team/booking/concerts', query: { new: '1' } }" class="bhq-btn bhq-btn-primary">
        ＋ {{ bt('addShowShort') }}
      </router-link>
    </div>

    <template v-if="snapshot && viewMode === 'month'">
      <!-- Month Performances & Bookings Summary Panel -->
      <section class="bhq-panel" data-testid="cal-month-summary">
        <div class="bhq-panel-head">
          <div>
            <h2>{{ monthLabel }} {{ year }} — {{ bt('monthPerformancesTitle') }}</h2>
            <p>{{ showCount(schedule.concerts.length) }}<template v-if="schedule.days.length"> · {{ bt('dayEntries') }} {{ schedule.days.length }}</template></p>
          </div>
        </div>

        <div v-if="schedule.concerts.length === 0 && schedule.days.length === 0" style="color: var(--bhq-muted); font-size: 13px;">
          {{ bt(showAvailability ? 'monthPerformancesEmpty' : 'noShows') }}
        </div>
        <div v-else>
          <div v-for="c in schedule.concerts" :key="'c-' + c.id" class="bhq-priority-item">
            <div>
              <strong>{{ c.date }} · {{ c.title }}</strong>
              <small>{{ c.city || '—' }} · {{ c.kind }}<span v-if="c.needsReview"> · {{ bt('needsReview') }}</span></small>
            </div>
            <button type="button" class="bhq-btn bhq-btn-sm" :disabled="locked" @click="editor.editConcert(c)">{{ bt('edit') }}</button>
          </div>
          <div v-for="d in schedule.days" :key="'d-' + d.date" class="bhq-priority-item">
            <div>
              <strong>{{ d.date }} · {{ d.title || bt('status.' + d.status) }}</strong>
              <small>{{ d.city || '—' }} · {{ bt('status.' + d.status) }}</small>
            </div>
            <button type="button" class="bhq-btn bhq-btn-sm" :disabled="locked" @click="openDayModal(d.date)">{{ bt('edit') }}</button>
          </div>
        </div>
      </section>
    </template>

    <!-- List View -->
    <template v-else-if="snapshot">
      <div class="bhq-filterbar">
        <div class="bhq-searchbox"><input v-model="listSearch" type="search" class="bhq-input" :placeholder="bt('searchCalendar')" /></div>
        <router-link v-if="!locked" :to="{ path: '/team/booking/concerts', query: { new: '1' } }" class="bhq-btn bhq-btn-primary">
          ＋ {{ bt('addShow') }}
        </router-link>
      </div>
      <div class="bhq-table-wrap">
        <table class="bhq-table">
          <thead>
            <tr>
              <th>{{ bt('concertDate') }}</th>
              <th>{{ bt('dayStatus') }}</th>
              <th>{{ bt('dayTitle') }}</th>
              <th>{{ bt('dayCity') }}</th>
              <th>{{ bt('concertKind') }}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="filteredListRows.length === 0">
              <td colspan="6" style="text-align: center; color: var(--bhq-muted);">{{ bt(listSearch.trim() ? 'noResults' : showAvailability ? 'monthPerformancesEmpty' : 'noShows') }}</td>
            </tr>
            <tr v-for="row in filteredListRows" :key="row.key">
              <td :data-label="bt('concertDate')"><strong>{{ row.date }}</strong></td>
              <td :data-label="bt('dayStatus')">
                <span class="bhq-pill" :class="row.pillClass">{{ row.statusLabel }}</span>
              </td>
              <td :data-label="bt('dayTitle')"><strong>{{ row.title }}</strong></td>
              <td :data-label="bt('dayCity')">{{ row.city || '—' }}</td>
              <td :data-label="bt('concertKind')">{{ row.kind }}</td>
              <td>
                <button v-if="row.source === 'day'" type="button" class="bhq-btn bhq-btn-sm" :disabled="locked" @click="openDayModal(row.date)">
                  {{ bt('edit') }}
                </button>
                <button v-else type="button" class="bhq-btn bhq-btn-sm" :disabled="locked" @click="editor.editConcert(row.concert)">
                  {{ bt('edit') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <ScheduleStatus v-if="!locked" />
    <AvailabilityRange v-if="rangeOpen" :month="monthPrefix" @close="rangeOpen = false" @saved="rangeSaved" />

    <CalendarEditor ref="editor" :items="allConcerts" @update-day="updateDay" @show-availability="showAvailability = true" />
  </div>
</template>

<script setup>
import ScheduleStatus from '../components/ScheduleStatus.vue'
import { ref, computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import AvailabilityRange from '../components/AvailabilityRange.vue'
import GoogleCalendar from '../components/GoogleCalendar.vue'
import { readSchedule, useScheduleRefresh } from '../useScheduleRefresh'
import { bt, bookingLang } from '../i18n'
import { useBookingStore } from '../useBookingStore'
import CalendarEditor from '../components/CalendarEditor.vue'
import { buildCalendarMonth, effectiveDayStatus, statusPillClass } from '../calendarUtils'
import { todayIso } from '../insightsUtils'

const bookingStore = useBookingStore()

const editor = ref(null)
const route = useRoute()
function noticeMonth(day) {
  return typeof day === 'string' && /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(day)
    ? day.split('-').map(Number) : null
}
const initialMonth = noticeMonth(route.query.day) || [2027, 1]
const year = ref(initialMonth[0])
const month = ref(initialMonth[1])
const viewMode = ref('month')
const showAvailability = ref(route.query.availability === '1')
const rangeOpen = ref(false)
function showMonth(iso) {
  const [y, m] = iso.split('-').map(Number)
  const sameYear = year.value === y
  year.value = y
  month.value = m
  viewMode.value = 'month'
  if (sameYear) reloadCalendar()
}

function rangeSaved(start) {
  rangeOpen.value = false
  showAvailability.value = true
  showMonth(start)
}

watch(() => route.query, ({ day: iso, availability }) => {
  if (availability === '1') showAvailability.value = true
  if (noticeMonth(iso)) showMonth(iso)
})
const listSearch = ref('')
const { snapshot, locked, refresh: reloadCalendar } = useScheduleRefresh(async () => {
  const [days, concerts] = await Promise.all([
    readSchedule('days', { year: year.value }),
    readSchedule('concerts')
  ])
  const byDate = {}
  for (const day of days) byDate[day.date] = { ...day, status: effectiveDayStatus(day) }
  return { byDate, concerts }
}, year)
const daysByIso = computed(() => snapshot.value?.byDate || {})
const allConcerts = computed(() => snapshot.value?.concerts || [])

function openDayModal(iso) {
  editor.value.openDay(iso, daysByIso.value[iso])
}

function updateDay(iso, record) {
  if (record) daysByIso.value[iso] = { ...record, status: effectiveDayStatus(record) }
  else delete daysByIso.value[iso]
}

const monthLabel = computed(() =>
  new Date(year.value, month.value - 1).toLocaleString(bookingLang.value, { month: 'long' })
)
const years = computed(() => {
  const recorded = allConcerts.value.map(c => Number(c.date?.slice(0, 4))).filter(Boolean)
  const first = Math.min(2023, year.value, ...recorded)
  const last = Math.max(2028, new Date().getFullYear() + 2, year.value, ...recorded)
  return Array.from({ length: last - first + 1 }, (_, i) => first + i)
})

const weekdays = computed(() => {
  if (bookingLang.value === 'ko') return ['월', '화', '수', '목', '금', '토', '일']
  if (bookingLang.value === 'de') return ['MO', 'DI', 'MI', 'DO', 'FR', 'SA', 'SO']
  return ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
})

const monthPrefix = computed(() => `${year.value}-${String(month.value).padStart(2, '0')}`)

const schedule = computed(() =>
  buildCalendarMonth(year.value, month.value, allConcerts.value, daysByIso.value, showAvailability.value)
)

const filteredListRows = computed(() => {
  const today = todayIso()
  const rows = [
    ...schedule.value.concerts.map((c) => ({
      key: 'c-' + c.id,
      source: 'concert',
      concert: c,
      date: c.endDate ? `${c.date} – ${c.endDate}` : c.date,
      statusLabel: c.needsReview ? bt('timelineCheck') : c.date < today ? bt('timelinePlayed') : bt('timelineUpcoming'),
      pillClass: c.needsReview ? 'review' : 'fixed',
      title: c.title,
      city: c.city,
      kind: c.kind
    })),
    ...schedule.value.days.map((d) => ({
      key: 'd-' + d.date,
      source: 'day',
      date: d.date,
      statusLabel: bt('status.' + d.status),
      pillClass: statusPillClass(d.status),
      title: d.title || bt('status.' + d.status),
      city: d.city,
      kind: bt('navCalendar')
    }))
  ]
  const q = listSearch.value.trim().toLowerCase()
  if (!q) return rows
  return rows.filter((r) =>
    [r.date, r.statusLabel, r.title, r.city, r.kind].some((v) => String(v || '').toLowerCase().includes(q))
  )
})

function showCount(count) {
  return bt(count === 1 ? 'oneShow' : 'manyShows').replace('{n}', count)
}

function gridStatus(status) {
  const label = bt('status.' + status)
  return bookingLang.value === 'ko' ? label.split(' (')[0] : label
}

function cellLabel({ iso, shows, visibleDay, note }) {
  return [iso, shows.length && showCount(shows.length), visibleDay && bt('status.' + visibleDay.status), note]
    .filter(Boolean).join(' · ')
}

function shiftMonth(delta) {
  let m = month.value + delta
  let y = year.value
  if (m < 1) {
    m = 12
    y -= 1
  } else if (m > 12) {
    m = 1
    y += 1
  }
  year.value = y
  month.value = m
}

</script>

<style scoped>
.bhq-cal-cell.notice-date { box-shadow: inset 0 0 0 2px var(--bhq-accent); }
</style>
