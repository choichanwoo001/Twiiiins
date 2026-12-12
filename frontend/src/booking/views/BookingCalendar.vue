<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <p class="bhq-eyebrow">TWIIIINS BOOKING HQ</p>
        <h1>{{ bt('calendarTitle') }}</h1>
        <p>{{ bt('calendarSubtitle') }}</p>
      </div>
      <div class="bhq-head-actions">
        <button class="bhq-btn" type="button" :disabled="locked" data-testid="range-open"
          @click="rangeOpen = true">{{ bt('rangeTitle') }}</button>
        <button type="button" class="bhq-btn" @click="shiftYear(-1)" :aria-label="bt('prevYear')" data-testid="cal-prev-year">« {{ year - 1 }}</button>
        <button type="button" class="bhq-btn" @click="shiftMonth(-1)" :aria-label="bt('prevMonth')" data-testid="cal-prev-month">‹</button>
        <strong style="min-width: 96px; text-align: center; font-size: 16px;" data-testid="cal-heading">
          {{ year }}-{{ String(month).padStart(2, '0') }}
        </strong>
        <button type="button" class="bhq-btn" @click="shiftMonth(1)" :aria-label="bt('nextMonth')" data-testid="cal-next-month">›</button>
        <button type="button" class="bhq-btn" @click="shiftYear(1)" :aria-label="bt('nextYear')" data-testid="cal-next-year">{{ year + 1 }} »</button>
        <div class="bhq-toggle" role="group" aria-label="Calendar view">
          <button type="button" :class="{ active: viewMode === 'month' }" @click="viewMode = 'month'" data-testid="cal-view-month">
            {{ bt('viewMonth') }}
          </button>
          <button type="button" :class="{ active: viewMode === 'list' }" @click="viewMode = 'list'" data-testid="cal-view-list">
            {{ bt('viewList') }}
          </button>
        </div>
      </div>
    </div>
    <ScheduleStatus />

    <template v-if="snapshot && viewMode === 'month'">
      <div class="bhq-panel" style="padding: 0; overflow: hidden;">
        <div class="bhq-cal-grid">
          <div v-for="wd in weekdays" :key="wd" class="bhq-cal-weekday">{{ wd }}</div>
          <button
            v-for="cell in monthCells"
            :key="cell.key"
            type="button"
            class="bhq-cal-cell"
            :class="{
              dim: cell.dim,
              'notice-date': !cell.dim && cell.iso === route.query.day,
              'has-data': !cell.dim && Boolean(daysByIso[cell.iso]),
              'has-history': !cell.dim && (concertsByIso[cell.iso]?.length || 0) > 0
            }"
            :disabled="cell.dim || locked"
            :data-date="cell.dim ? undefined : cell.iso"
            @click="!cell.dim && openDayModal(cell.iso)"
          >
            <template v-if="!cell.dim">
              <span class="bhq-cal-daynum">{{ cell.day }}</span>
              <span
                v-if="(concertsByIso[cell.iso]?.length || 0) > 0"
                class="bhq-pill bhq-cal-show-pill"
              >
                ♪ {{ concertsByIso[cell.iso].length }}
              </span>
              <span
                v-if="daysByIso[cell.iso]"
                class="bhq-pill"
                :class="statusPillClass(daysByIso[cell.iso].status)"
              >
                {{ bt('status.' + daysByIso[cell.iso].status) }}
              </span>
              <span v-if="cellNote(cell.iso)" class="bhq-cal-note">
                {{ cellNote(cell.iso) }}
              </span>
            </template>
          </button>
        </div>
      </div>

      <!-- Month Performances & Bookings Summary Panel -->
      <section class="bhq-panel" data-testid="cal-month-summary">
        <div class="bhq-panel-head">
          <div>
            <h2>{{ year }}-{{ String(month).padStart(2, '0') }} — {{ bt('monthPerformancesTitle') }}</h2>
            <p>{{ monthConcerts.length }} {{ bt('navConcerts') }} · {{ monthDays.length }} {{ bt('navCalendar') }}</p>
          </div>
          <router-link v-if="!locked" :to="{ path: '/team/booking/concerts', query: { new: '1' } }" class="bhq-btn bhq-btn-primary bhq-btn-sm">
            ＋ {{ bt('addShow') }}
          </router-link>
        </div>

        <div v-if="monthConcerts.length === 0 && monthDays.length === 0" style="color: var(--bhq-muted); font-size: 13px;">
          {{ bt('monthPerformancesEmpty') }}
        </div>
        <div v-else>
          <div v-for="c in monthConcerts" :key="'c-' + c.id" class="bhq-priority-item">
            <div>
              <strong>{{ c.date }} · {{ c.title }}</strong>
              <small>{{ c.city || '—' }} · {{ c.kind }}<span v-if="c.needsReview"> · {{ bt('needsReview') }}</span></small>
            </div>
            <router-link to="/team/booking/concerts" class="bhq-btn bhq-btn-sm">{{ bt('edit') }}</router-link>
          </div>
          <div v-for="d in monthDays" :key="'d-' + d.date" class="bhq-priority-item">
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
        <input v-model="listSearch" type="search" class="bhq-input" :placeholder="bt('search')" style="flex: 1 1 200px;" />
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
              <td colspan="6" style="text-align: center; color: var(--bhq-muted);">{{ bt('monthPerformancesEmpty') }}</td>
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
                <router-link v-else to="/team/booking/concerts" class="bhq-btn bhq-btn-sm">
                  {{ bt('edit') }}
                </router-link>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <AvailabilityRange v-if="rangeOpen" :month="monthPrefix" @close="rangeOpen = false" @saved="rangeSaved" />

    <!-- Day Edit Modal / Bottom Sheet -->
    <ConcertEditor ref="editor" :items="allConcerts" @saved="concertSaved" @refresh="reloadCalendar"
      @close="editingConcert = false" @conflict="dayConflict" />
    <div v-if="modalOpen && !editingConcert" class="bhq-modal-scrim" @click.self="closeModal">
      <div class="bhq-modal" role="dialog" aria-modal="true" data-testid="day-edit-modal">
        <div class="bhq-modal-head">
          <h2>{{ selectedDate }}</h2>
          <button type="button" class="bhq-btn bhq-btn-sm" @click="closeModal">{{ bt('close') }}</button>
        </div>

        <form @submit.prevent="saveDay">
          <div class="bhq-modal-body">
            <ScheduleStatus inline />
            <!-- Shows already recorded on this date -->
            <div v-if="selectedDateConcerts.length > 0" style="margin-bottom: 14px; padding: 10px 12px; background: var(--bhq-subtle); border: 1px solid var(--bhq-line); border-radius: 3px;">
              <strong style="display: block; font-size: 12px; margin-bottom: 6px;">{{ bt('showsInDate') }} ({{ selectedDateConcerts.length }})</strong>
              <div v-for="sc in selectedDateConcerts" :key="sc.id" style="display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; padding: 4px 0;">
                <span>♪ <strong>{{ sc.title }}</strong> <span style="color: var(--bhq-muted);">{{ sc.city }}</span></span>
                <button type="button" class="bhq-btn bhq-btn-sm" :disabled="locked" @click="editConcert(sc)">{{ bt('edit') }}</button>
              </div>
              <small v-if="hasConfirmed">{{ bt('manageFixed') }}</small>
            </div>

            <ConflictBanner
              :visible="Boolean(conflictLatest)"
              @load-latest="applyConflictLatest"
              @cancel-edit="closeModal"
            />

            <div class="bhq-field-grid">
              <div class="bhq-field">
                <label for="day-status">{{ bt('dayStatus') }}</label>
                <select id="day-status" :disabled="hasConfirmed" v-model="form.status" class="bhq-select">
                  <option v-for="st in DAY_STATUS_OPTIONS" :key="st" :value="st">
                    {{ bt('status.' + st) }}
                  </option>
                </select>
              </div>
              <div class="bhq-field">
                <label for="day-availability">{{ bt('dayAvailability') }}</label>
                <input id="day-availability" v-model="form.availability" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label for="day-title">{{ bt('dayTitle') }}</label>
                <input id="day-title" v-model="form.title" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field">
                <label for="day-city">{{ bt('dayCity') }}</label>
                <input id="day-city" v-model="form.city" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label for="day-contact">{{ bt('dayContact') }}</label>
                <input id="day-contact" v-model="form.contact" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label for="day-notes">{{ bt('dayNotes') }}</label>
                <textarea id="day-notes" v-model="form.notes" rows="3" class="bhq-textarea"></textarea>
              </div>
              <div class="bhq-field span-2" style="flex-direction: row; flex-wrap: wrap; gap: 12px;">
                <label style="display: inline-flex; align-items: center; gap: 5px;"><input type="checkbox" v-model="form.festival" /> {{ bt('flagFestival') }}</label>
                <label style="display: inline-flex; align-items: center; gap: 5px;"><input type="checkbox" v-model="form.privateEvent" /> {{ bt('flagPrivate') }}</label>
                <label style="display: inline-flex; align-items: center; gap: 5px;"><input type="checkbox" v-model="form.wedding" /> {{ bt('flagWedding') }}</label>
              </div>
            </div>
          </div>

          <div class="bhq-modal-foot">
            <div style="display: flex; gap: 8px; flex-wrap: wrap;">
              <button
                v-if="hasExistingRecord && !hasConfirmed"
                type="button"
                class="bhq-btn bhq-btn-danger"
                :disabled="saving || locked"
                @click="clearDay"
                data-testid="day-clear-btn"
              >
                {{ bt('clearDay') }}
              </button>
              <button v-if="!registering" type="button" class="bhq-btn" :disabled="locked" @click="addConcert">
                ＋ {{ bt('addShowOnDate') }}
              </button>
            </div>
            <div style="display: flex; gap: 8px;">
              <button type="button" class="bhq-btn" @click="closeModal">{{ bt('cancel') }}</button>
              <button type="submit" class="bhq-btn bhq-btn-primary" :disabled="saving || locked" data-testid="day-save-btn">
                {{ registering ? bt('addConcert') : bt('save') }}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup>
import ScheduleStatus from '../components/ScheduleStatus.vue'
import { ref, computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import AvailabilityRange from '../components/AvailabilityRange.vue'
import { readSchedule, useScheduleRefresh } from '../useScheduleRefresh'
import apiClient from '../../api/axios'
import { bt, bookingLang } from '../i18n'
import { useBookingStore } from '../useBookingStore'
import ConcertEditor from '../components/ConcertEditor.vue'
import ConflictBanner from '../components/ConflictBanner.vue'
import { buildMonthGrid, DAY_STATUS_OPTIONS, effectiveDayStatus, statusPillClass } from '../calendarUtils'
import { todayIso } from '../insightsUtils'

const bookingStore = useBookingStore()

const editor = ref(null)
const editingConcert = ref(false)
const route = useRoute()
function noticeMonth(day) {
  return typeof day === 'string' && /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(day)
    ? day.split('-').map(Number) : null
}
const initialMonth = noticeMonth(route.query.day) || [2027, 1]
const year = ref(initialMonth[0])
const month = ref(initialMonth[1])
const viewMode = ref('month')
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
  showMonth(start)
}

watch(() => route.query, ({ day: iso }) => {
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
const modalOpen = ref(false)
const selectedDate = ref('')
const hasExistingRecord = ref(false)
const saving = ref(false)
const conflictLatest = ref(null)

const form = ref(emptyForm())

function emptyForm() {
  return {
    status: 'Open',
    availability: '',
    title: '',
    city: '',
    contact: '',
    notes: '',
    festival: false,
    privateEvent: false,
    wedding: false,
    version: null
  }
}

const weekdays = computed(() => {
  if (bookingLang.value === 'ko') return ['월', '화', '수', '목', '금', '토', '일']
  if (bookingLang.value === 'de') return ['MO', 'DI', 'MI', 'DO', 'FR', 'SA', 'SO']
  return ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
})

const monthCells = computed(() => buildMonthGrid(year.value, month.value))
const monthPrefix = computed(() => `${year.value}-${String(month.value).padStart(2, '0')}`)

const concertsByIso = computed(() => {
  const map = {}
  for (const c of allConcerts.value) {
    if (!c?.date) continue
    for (const cell of monthCells.value) {
      if (!cell.iso || cell.iso < c.date || cell.iso > (c.endDate || c.date)) continue
      map[cell.iso] ||= []
      map[cell.iso].push(c)
    }
  }
  return map
})

const monthConcerts = computed(() =>
  allConcerts.value
    .filter((c) => {
      if (!c?.date) return false
      if (String(c.date).startsWith(monthPrefix.value)) return true
      if (c.endDate) {
        return c.date <= `${monthPrefix.value}-31` && c.endDate >= `${monthPrefix.value}-01`
      }
      return false
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
)

const monthDays = computed(() =>
  Object.values(daysByIso.value)
    .filter((d) => String(d.date).startsWith(monthPrefix.value)
      && !concertsByIso.value[d.date]?.some(c => !c.needsReview))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
)

const selectedDateConcerts = computed(() => concertsByIso.value[selectedDate.value] || [])

const hasConfirmed = computed(() => selectedDateConcerts.value.some(c => !c.needsReview))
const registering = computed(() => form.value.status === 'Fixed' && !hasConfirmed.value)

function addConcert() {
  editingConcert.value = true
  editor.value.openCreate(selectedDate.value, registering.value ? { ...form.value } : null)
}

function editConcert(show) {
  editingConcert.value = true
  editor.value.openEdit(show)
}

function concertSaved() {
  closeModal()
  reloadCalendar()
}

function dayConflict(latest) {
  conflictLatest.value = latest
  reloadCalendar()
}

const filteredListRows = computed(() => {
  const today = todayIso()
  const rows = [
    ...monthConcerts.value.map((c) => ({
      key: 'c-' + c.id,
      source: 'concert',
      date: c.endDate ? `${c.date} – ${c.endDate}` : c.date,
      statusLabel: c.needsReview ? bt('timelineCheck') : c.date < today ? bt('timelinePlayed') : bt('timelineUpcoming'),
      pillClass: c.needsReview ? 'review' : 'fixed',
      title: c.title,
      city: c.city,
      kind: c.kind
    })),
    ...monthDays.value.map((d) => ({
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

function cellNote(iso) {
  const shows = concertsByIso.value[iso]
  if (shows && shows.length > 0) {
    return shows.map((s) => s.title).join(' · ')
  }
  const d = daysByIso.value[iso]
  return d?.title || d?.city || ''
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

function shiftYear(delta) {
  year.value += delta
}

function populateFormFromRecord(record) {
  form.value = {
    status: effectiveDayStatus(record),
    availability: record.availability || '',
    title: record.title || '',
    city: record.city || '',
    contact: record.contact || '',
    notes: record.notes || '',
    festival: Boolean(record.festival),
    privateEvent: Boolean(record.privateEvent),
    wedding: Boolean(record.wedding),
    version: record.version ?? null
  }
}

function openDayModal(iso) {
  selectedDate.value = iso
  conflictLatest.value = null
  const existing = daysByIso.value[iso]
  if (existing) {
    hasExistingRecord.value = true
    populateFormFromRecord(existing)
  } else {
    hasExistingRecord.value = false
    form.value = emptyForm()
  }
  if (hasConfirmed.value) form.value.status = 'Fixed'
  modalOpen.value = true
}

function closeModal() {
  modalOpen.value = false
  conflictLatest.value = null
}

function applyConflictLatest() {
  if (!conflictLatest.value) return
  daysByIso.value[selectedDate.value] = { ...conflictLatest.value, status: effectiveDayStatus(conflictLatest.value) }
  hasExistingRecord.value = true
  populateFormFromRecord(conflictLatest.value)
  conflictLatest.value = null
}

async function saveDay() {
  if (locked.value) return
  if (registering.value) return addConcert()
  saving.value = true
  conflictLatest.value = null
  try {
    const res = await apiClient.put(`/booking/days/${selectedDate.value}`, form.value, { handleErrorLocally: true })
    if (res.data?.data) {
      daysByIso.value[selectedDate.value] = res.data.data
    }
    reloadCalendar()
    bookingStore.showToast(bt('save'))
    closeModal()
  } catch (err) {
    if (err.response?.status === 409 && err.response?.data?.data) {
      dayConflict(err.response.data.data)
    } else {
      bookingStore.showToast(err.response?.data?.error?.message || 'Save failed')
    }
  } finally {
    saving.value = false
  }
}

async function clearDay() {
  if (locked.value) return
  saving.value = true
  conflictLatest.value = null
  try {
    const params = form.value.version !== null ? { version: form.value.version } : {}
    await apiClient.delete(`/booking/days/${selectedDate.value}`, { params, handleErrorLocally: true })
    delete daysByIso.value[selectedDate.value]
    reloadCalendar()
    bookingStore.showToast(bt('clearDay'))
    closeModal()
  } catch (err) {
    if (err.response?.status === 409 && err.response?.data?.data) {
      conflictLatest.value = err.response.data.data
    } else {
      bookingStore.showToast(err.response?.data?.error?.message || 'Delete failed')
    }
  } finally {
    saving.value = false
  }
}

</script>

<style scoped>
.bhq-cal-cell.notice-date { box-shadow: inset 0 0 0 2px var(--bhq-accent); }
</style>
