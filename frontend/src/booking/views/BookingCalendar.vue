<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <p class="bhq-eyebrow">TWIIIINS BOOKING HQ</p>
        <h1>{{ bt('calendarTitle') }}</h1>
        <p>{{ bt('calendarSubtitle') }}</p>
      </div>
      <div class="bhq-head-actions">
        <button type="button" class="bhq-btn" @click="shiftYear(-1)" :aria-label="bt('prevYear')" data-testid="cal-prev-year">« {{ year - 1 }}</button>
        <button type="button" class="bhq-btn" @click="shiftMonth(-1)" :aria-label="bt('prevMonth')" data-testid="cal-prev-month">‹</button>
        <strong style="min-width: 112px; text-align: center; font-size: 16px;" data-testid="cal-heading">
          {{ year }}-{{ String(month).padStart(2, '0') }}
        </strong>
        <button type="button" class="bhq-btn" @click="shiftMonth(1)" :aria-label="bt('nextMonth')" data-testid="cal-next-month">›</button>
        <button type="button" class="bhq-btn" @click="shiftYear(1)" :aria-label="bt('nextYear')" data-testid="cal-next-year">{{ year + 1 }} »</button>
      </div>
    </div>

    <div class="bhq-panel" style="padding: 0; overflow: hidden;">
      <div class="bhq-cal-grid">
        <div v-for="wd in weekdays" :key="wd" class="bhq-cal-weekday">{{ wd }}</div>
        <button
          v-for="cell in monthCells"
          :key="cell.key"
          type="button"
          class="bhq-cal-cell"
          :class="{ dim: cell.dim, 'has-data': !cell.dim && Boolean(daysByIso[cell.iso]) }"
          :disabled="cell.dim"
          :data-date="cell.dim ? undefined : cell.iso"
          @click="!cell.dim && openDayModal(cell.iso)"
        >
          <template v-if="!cell.dim">
            <span class="bhq-cal-daynum">{{ cell.day }}</span>
            <span
              v-if="daysByIso[cell.iso]"
              class="bhq-pill"
              :class="statusPillClass(daysByIso[cell.iso].status)"
            >
              {{ bt('status.' + daysByIso[cell.iso].status) }}
            </span>
            <span v-if="daysByIso[cell.iso]?.title || daysByIso[cell.iso]?.city" class="bhq-cal-note">
              {{ daysByIso[cell.iso].title || daysByIso[cell.iso].city }}
            </span>
          </template>
        </button>
      </div>
    </div>

    <!-- Day Edit Modal / Bottom Sheet -->
    <div v-if="modalOpen" class="bhq-modal-scrim" @click.self="closeModal">
      <div class="bhq-modal" role="dialog" aria-modal="true" data-testid="day-edit-modal">
        <div class="bhq-modal-head">
          <h2>{{ selectedDate }}</h2>
          <button type="button" class="bhq-btn bhq-btn-sm" @click="closeModal">{{ bt('close') }}</button>
        </div>

        <form @submit.prevent="saveDay">
          <div class="bhq-modal-body">
            <ConflictBanner
              :visible="Boolean(conflictLatest)"
              @load-latest="applyConflictLatest"
              @cancel-edit="closeModal"
            />

            <div class="bhq-field-grid">
              <div class="bhq-field">
                <label for="day-status">{{ bt('dayStatus') }}</label>
                <select id="day-status" v-model="form.status" class="bhq-select">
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
                <label style="display: inline-flex; align-items: center; gap: 5px;"><input type="checkbox" v-model="form.available" /> {{ bt('flagAvailable') }}</label>
                <label style="display: inline-flex; align-items: center; gap: 5px;"><input type="checkbox" v-model="form.fixed" /> {{ bt('flagFixed') }}</label>
                <label style="display: inline-flex; align-items: center; gap: 5px;"><input type="checkbox" v-model="form.festival" /> {{ bt('flagFestival') }}</label>
                <label style="display: inline-flex; align-items: center; gap: 5px;"><input type="checkbox" v-model="form.privateEvent" /> {{ bt('flagPrivate') }}</label>
                <label style="display: inline-flex; align-items: center; gap: 5px;"><input type="checkbox" v-model="form.wedding" /> {{ bt('flagWedding') }}</label>
              </div>
            </div>
          </div>

          <div class="bhq-modal-foot">
            <div>
              <button
                v-if="hasExistingRecord"
                type="button"
                class="bhq-btn bhq-btn-danger"
                :disabled="saving"
                @click="clearDay"
                data-testid="day-clear-btn"
              >
                {{ bt('clearDay') }}
              </button>
            </div>
            <div style="display: flex; gap: 8px;">
              <button type="button" class="bhq-btn" @click="closeModal">{{ bt('cancel') }}</button>
              <button type="submit" class="bhq-btn bhq-btn-primary" :disabled="saving" data-testid="day-save-btn">
                {{ bt('save') }}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import apiClient from '../../api/axios'
import { bt, bookingLang } from '../i18n'
import { useBookingStore } from '../useBookingStore'
import ConflictBanner from '../components/ConflictBanner.vue'
import { buildMonthGrid, DAY_STATUS_OPTIONS, statusPillClass } from '../calendarUtils'

const bookingStore = useBookingStore()

const year = ref(2027)
const month = ref(1)
const daysByIso = ref({})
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
    fixed: false,
    available: false,
    version: null
  }
}

const weekdays = computed(() => {
  if (bookingLang.value === 'ko') return ['월', '화', '수', '목', '금', '토', '일']
  if (bookingLang.value === 'de') return ['MO', 'DI', 'MI', 'DO', 'FR', 'SA', 'SO']
  return ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
})

const monthCells = computed(() => buildMonthGrid(year.value, month.value))

async function loadYearDays() {
  try {
    const res = await apiClient.get('/booking/days', { params: { year: year.value }, handleErrorLocally: true })
    const list = res.data?.data || []
    const map = {}
    for (const item of list) {
      map[item.date] = item
    }
    daysByIso.value = map
  } catch {
    daysByIso.value = {}
  }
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
    status: record.status || 'Not specified',
    availability: record.availability || '',
    title: record.title || '',
    city: record.city || '',
    contact: record.contact || '',
    notes: record.notes || '',
    festival: Boolean(record.festival),
    privateEvent: Boolean(record.privateEvent),
    wedding: Boolean(record.wedding),
    fixed: Boolean(record.fixed),
    available: Boolean(record.available),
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
  modalOpen.value = true
}

function closeModal() {
  modalOpen.value = false
  conflictLatest.value = null
}

function applyConflictLatest() {
  if (!conflictLatest.value) return
  daysByIso.value[selectedDate.value] = conflictLatest.value
  hasExistingRecord.value = true
  populateFormFromRecord(conflictLatest.value)
  conflictLatest.value = null
}

async function saveDay() {
  saving.value = true
  conflictLatest.value = null
  try {
    const res = await apiClient.put(`/booking/days/${selectedDate.value}`, form.value, { handleErrorLocally: true })
    if (res.data?.data) {
      daysByIso.value[selectedDate.value] = res.data.data
    }
    bookingStore.showToast(`${selectedDate.value} saved`)
    closeModal()
  } catch (err) {
    if (err.response?.status === 409 && err.response?.data?.data) {
      conflictLatest.value = err.response.data.data
    } else {
      bookingStore.showToast(err.response?.data?.error?.message || 'Save failed')
    }
  } finally {
    saving.value = false
  }
}

async function clearDay() {
  saving.value = true
  conflictLatest.value = null
  try {
    await apiClient.delete(`/booking/days/${selectedDate.value}`, {
      params: form.value.version != null ? { version: form.value.version } : undefined,
      handleErrorLocally: true
    })
    delete daysByIso.value[selectedDate.value]
    bookingStore.showToast(`${selectedDate.value} cleared`)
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

watch(year, () => {
  loadYearDays()
})

onMounted(() => {
  loadYearDays()
})
</script>
