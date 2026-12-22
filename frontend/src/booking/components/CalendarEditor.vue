<template>
  <ConcertEditor ref="concertEditor" :items="items" @saved="concertSaved" @refresh="refresh"
    @close="editingConcert = false" />
  <div v-if="selectedDate && !editingConcert" class="bhq-modal-scrim" @click.self="closeDay">
    <div class="bhq-modal" role="dialog" aria-modal="true" data-testid="day-edit-modal">
      <div class="bhq-modal-head">
        <div>
          <small>{{ hasExistingRecord || shows.length ? bt('editRecord') : bt('createRecord') }}</small>
          <h2>{{ selectedDate }}</h2>
        </div>
        <button type="button" class="bhq-close-btn" :aria-label="bt('close')" @click="closeDay">×</button>
      </div>

      <form @submit.prevent="persistDay('save')">
        <div class="bhq-modal-body">
          <ScheduleStatus inline />
          <!-- Shows already recorded on this date -->
          <div v-if="shows.length > 0" style="margin-bottom: 14px; padding: 10px 12px; background: var(--bhq-subtle); border: 1px solid var(--bhq-line); border-radius: 3px;">
            <strong style="display: block; font-size: 12px; margin-bottom: 6px;">{{ bt('showsInDate') }} ({{ shows.length }})</strong>
            <div v-for="sc in shows" :key="sc.id" style="display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; padding: 4px 0;">
              <span>♪ <strong>{{ sc.title }}</strong> <span style="color: var(--bhq-muted);">{{ sc.city }}</span></span>
              <button type="button" class="bhq-btn bhq-btn-sm" :disabled="locked" @click="editConcert(sc)">{{ bt('edit') }}</button>
            </div>
            <small v-if="hasConfirmed">{{ bt('manageFixed') }}</small>
          </div>

          <ConflictBanner
            :visible="Boolean(conflict)" :state="conflict?.state" @retry="lookup"
            @load-latest="applyConflictLatest"
            @cancel-edit="closeDay"
          />

          <div class="bhq-field-grid">
            <div class="bhq-field">
              <label for="day-status">{{ bt('dayStatus') }}</label>
              <select id="day-status" :disabled="hasConfirmed" v-model="form.status" class="bhq-select">
                <option v-for="st in DAY_STATUS_OPTIONS" :key="st" :value="st">
                  {{ bt('status.' + st) }}
                </option>
              </select>
              <small v-if="form.status === 'Blocked'">{{ bt('blockedHelp') }}</small>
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
              :disabled="saving || locked || Boolean(conflict)"
              @click="persistDay('clear')"
              data-testid="day-clear-btn"
            >
              {{ bt('clearDay') }}
            </button>
            <button v-if="!registering" type="button" class="bhq-btn" :disabled="locked || saving || Boolean(conflict)" @click="addConcert">
              ＋ {{ bt('addShowOnDate') }}
            </button>
          </div>
          <div style="display: flex; gap: 8px;">
            <button type="button" class="bhq-btn" @click="closeDay">{{ bt('cancel') }}</button>
            <button type="submit" class="bhq-btn bhq-btn-primary" :disabled="saving || locked || Boolean(conflict)" data-testid="day-save-btn">
              {{ registering ? bt('addConcert') : bt('save') }}
            </button>
          </div>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup>
import { useScheduleConflict } from '../useScheduleConflict'
import { computed, ref } from 'vue'
import apiClient from '../../api/axios'
import { concertOverlaps, DAY_STATUS_OPTIONS, effectiveDayStatus } from '../calendarUtils'
import { bt } from '../i18n'
import { useBookingStore } from '../useBookingStore'
import { useRefreshStatus } from '../useScheduleRefresh'
import ConcertEditor from './ConcertEditor.vue'
import ConflictBanner from './ConflictBanner.vue'
import ScheduleStatus from './ScheduleStatus.vue'

const props = defineProps({ items: { type: Array, required: true } })
const emit = defineEmits(['update-day', 'show-availability'])
const { locked, refresh } = useRefreshStatus()
const bookingStore = useBookingStore()
const concertEditor = ref(null)
const editingConcert = ref(false)
const selectedDate = ref('')
const hasExistingRecord = ref(false)
const saving = ref(false)
const { conflict, handleConflict, lookup } = useScheduleConflict()
const form = ref(null)

const shows = computed(() => props.items.filter(show => concertOverlaps(show, selectedDate.value)))
const hasConfirmed = computed(() => shows.value.some(show => !show.needsReview))
const registering = computed(() => form.value.status === 'Fixed' && !hasConfirmed.value)

function dayForm(record) {
  return {
    status: record ? effectiveDayStatus(record) : 'Open',
    availability: record?.availability || '',
    title: record?.title || '',
    city: record?.city || '',
    contact: record?.contact || '',
    notes: record?.notes || '',
    festival: Boolean(record?.festival),
    privateEvent: Boolean(record?.privateEvent),
    wedding: Boolean(record?.wedding),
    version: record?.version ?? null
  }
}

function openDay(iso, record) {
  selectedDate.value = iso
  conflict.value = null
  hasExistingRecord.value = Boolean(record)
  form.value = dayForm(record)
  if (hasConfirmed.value) form.value.status = 'Fixed'
}

function closeDay() {
  selectedDate.value = ''
  conflict.value = null
}

function addConcert() {
  editingConcert.value = true
  concertEditor.value.openCreate(selectedDate.value, registering.value ? { ...form.value } : null)
}

function editConcert(show) {
  editingConcert.value = true
  concertEditor.value.openEdit(show)
}

function concertSaved() {
  closeDay()
  refresh()
}

function applyConflictLatest() {
  const latest = conflict.value.latest
  emit('update-day', selectedDate.value, latest || null)
  hasExistingRecord.value = Boolean(latest)
  if (latest) form.value = dayForm(latest)
  else form.value.version = null
  conflict.value = null
  refresh()
}

async function persistDay(action) {
  if (locked.value || saving.value || conflict.value) return
  const clear = action === 'clear'
  if (!clear && registering.value) return addConcert()
  const date = selectedDate.value
  const draft = form.value
  const revealAvailability = !hasConfirmed.value
  const path = '/booking/days/' + date
  saving.value = true
  conflict.value = null
  try {
    if (clear) {
      const params = draft.version !== null ? { version: draft.version } : {}
      await apiClient.delete(path, { params, handleErrorLocally: true })
      emit('update-day', date, null)
    } else {
      const { data } = await apiClient.put(path, draft, { handleErrorLocally: true })
      if (data?.data) emit('update-day', date, data.data)
      if (revealAvailability) emit('show-availability')
    }
    refresh()
    bookingStore.showToast(bt(clear ? 'clearDay' : 'save'))
    // A different draft may have opened while the request was in flight.
    if (form.value === draft) closeDay()
  } catch (err) {
    if (form.value !== draft || selectedDate.value !== date) return
    if (!await handleConflict(err, 'days', date)) {
      bookingStore.showToast(err.response?.data?.error?.message || (clear ? 'Delete failed' : 'Save failed'))
    }
  } finally {
    saving.value = false
  }
}

defineExpose({ openDay, editConcert })
</script>
