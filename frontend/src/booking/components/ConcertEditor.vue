<template>
  <div v-if="modalOpen" class="bhq-modal-scrim" @click.self="!saving && closeModal()">
    <div class="bhq-modal" role="dialog" aria-modal="true" data-testid="concert-modal">
      <div class="bhq-modal-head">
        <div>
          <small>{{ editingId ? bt('editRecord') : bt('createRecord') }}</small>
          <h2>{{ bt('showRecord') }}</h2>
        </div>
        <button type="button" class="bhq-close-btn" :aria-label="bt('close')" :disabled="saving" @click="closeModal">×</button>
      </div>
      <template v-if="overlaps.length">
        <div class="bhq-modal-body" role="alert" data-testid="overlap-warning">
          <ScheduleStatus inline />
          <strong>{{ bt('concertOverlap') }}</strong>
          <p v-for="show in overlaps" :key="show.id" class="overlap-show">
            <b>{{ show.title }}</b><span v-if="show.city"> · {{ show.city }}</span><br>
            {{ show.date }}<span v-if="show.endDate && show.endDate !== show.date"> – {{ show.endDate }}</span>
          </p>
        </div>
        <div class="bhq-modal-foot">
          <button type="button" class="bhq-btn" :disabled="saving" @click="overlaps = []">{{ bt('goBack') }}</button>
          <button type="button" class="bhq-btn bhq-btn-primary" :disabled="saving || locked || Boolean(conflict)"
            data-testid="confirm-overlap" @click="save(true)">{{ bt('saveAnyway') }}</button>
        </div>
      </template>
      <form v-else @submit.prevent="save(false)">
        <div class="bhq-modal-body">
          <ScheduleStatus inline />
          <ConflictBanner
            :visible="Boolean(conflict)" :state="conflict?.state" @retry="lookup"
            @load-latest="applyConflictLatest"
            @cancel-edit="closeModal"
          />
          <div class="bhq-field-grid">
            <div class="bhq-field">
              <label for="bc-date">{{ bt('concertDate') }}</label>
              <input id="bc-date" :readonly="Boolean(calendarDay)" v-model="form.date" type="date" class="bhq-input" required />
            </div>
            <div class="bhq-field">
              <label for="bc-end">{{ bt('concertEndDate') }}</label>
              <input id="bc-end" v-model="form.endDate" type="date" class="bhq-input" />
            </div>
            <div class="bhq-field span-2">
              <label for="bc-title">{{ bt('concertTitle') }}</label>
              <input id="bc-title" v-model="form.title" type="text" class="bhq-input" required />
            </div>
            <div class="bhq-field span-2">
              <label for="bc-city">{{ bt('concertCity') }}</label>
              <input id="bc-city" v-model="form.city" type="text" class="bhq-input" />
            </div>
            <div class="bhq-field">
              <label for="bc-loc-city">{{ bt('locationCity') }}</label>
              <input id="bc-loc-city" v-model="form.locationCity" type="text" class="bhq-input" />
            </div>
            <div class="bhq-field">
              <label for="bc-country">{{ bt('countryLabel') }}</label>
              <select id="bc-country" v-model="form.country" class="bhq-select">
                <option v-for="c in COUNTRY_OPTIONS" :key="c" :value="c">{{ c || '—' }}</option>
              </select>
            </div>
            <div class="bhq-field">
              <label for="bc-show-type">{{ bt('showTypeLabel') }}</label>
              <select id="bc-show-type" v-model="form.showType" class="bhq-select">
                <option value="">—</option>
                <option v-for="st in SHOW_TYPE_OPTIONS" :key="st" :value="st">{{ st }}</option>
              </select>
            </div>
            <div class="bhq-field">
              <label for="bc-kind">{{ bt('concertKind') }}</label>
              <select id="bc-kind" v-model="form.kind" class="bhq-select">
                <option v-for="k in CONCERT_KIND_OPTIONS" :key="k" :value="k">{{ k }}</option>
              </select>
            </div>
            <div class="bhq-field span-2">
              <label for="bc-notes">{{ bt('concertNotes') }}</label>
              <textarea id="bc-notes" v-model="form.notes" rows="3" class="bhq-textarea"></textarea>
            </div>
            <div class="bhq-field span-2">
              <label style="display: inline-flex; align-items: center; gap: 6px;">
                <input type="checkbox" :disabled="Boolean(calendarDay)" v-model="form.needsReview" />
                {{ bt('needsReview') }}
              </label>
            </div>
          </div>
        </div>
        <div class="bhq-modal-foot">
          <div>
            <button v-if="editingId" type="button" class="bhq-btn bhq-btn-danger" :disabled="saving || locked || Boolean(conflict)" @click="removeItem">
              {{ bt('delete') }}
            </button>
          </div>
          <div style="display: flex; gap: 8px;">
            <button type="button" class="bhq-btn" :disabled="saving" @click="closeModal">{{ bt('cancel') }}</button>
            <button type="submit" class="bhq-btn bhq-btn-primary" :disabled="saving || locked || Boolean(conflict)" data-testid="concert-save-btn">
              {{ bt('save') }}
            </button>
          </div>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup>
import { useScheduleConflict } from '../useScheduleConflict'
import ScheduleStatus from './ScheduleStatus.vue'
import { ref } from 'vue'
import { useRefreshStatus } from '../useScheduleRefresh'

import apiClient from '../../api/axios'
import { bt } from '../i18n'
import { overlappingShows } from '../calendarUtils'
import { useBookingStore } from '../useBookingStore'
import ConflictBanner from './ConflictBanner.vue'
import { COUNTRY_OPTIONS, SHOW_TYPE_OPTIONS, CONCERT_KIND_OPTIONS } from '../insightsUtils'

const { locked } = useRefreshStatus()
const props = defineProps({ items: { type: Array, required: true } })
const emit = defineEmits(['saved', 'refresh', 'close'])
const bookingStore = useBookingStore()
const calendarDay = ref(null)
const modalOpen = ref(false)
const editingId = ref(null)
const saving = ref(false)
const overlaps = ref([])
const { conflict, handleConflict, lookup } = useScheduleConflict()
const form = ref(emptyForm())

function emptyForm(initialDate = '') {
  return {
    date: initialDate,
    endDate: '',
    title: '',
    city: '',
    locationCity: '',
    country: '',
    showType: '',
    kind: 'TWIIIINS',
    notes: '',
    needsReview: false,
    version: null
  }
}

function openCreate(initialDate = '', day = null) {
  calendarDay.value = day
  editingId.value = null
  conflict.value = null
  form.value = emptyForm(initialDate)
  if (day) Object.assign(form.value, { title: day.title, city: day.city, notes: day.notes })
  modalOpen.value = true
}

function populateForm(item) {
  form.value = {
    externalId: item.externalId,
    date: item.date || '',
    endDate: item.endDate || '',
    title: item.title || '',
    city: item.city || '',
    locationCity: item.locationCity || '',
    country: item.country || '',
    showType: item.showType || '',
    kind: item.kind || 'TWIIIINS',
    notes: item.notes || '',
    needsReview: Boolean(item.needsReview),
    version: item.version ?? null
  }
}

function openEdit(item) {
  calendarDay.value = null
  editingId.value = item.id
  conflict.value = null
  populateForm(item)
  modalOpen.value = true
}

function closeModal() {
  overlaps.value = []
  modalOpen.value = false
  emit('close')
  conflict.value = null
}

function applyConflictLatest() {
  const latest = conflict.value.latest
  if (calendarDay.value) {
    // The conflict concerns the linked day. Keep the concert form intact.
    calendarDay.value = latest ? { ...latest } : { ...calendarDay.value, version: null }
  } else if (latest) {
    populateForm(latest)
  } else {
    editingId.value = null
    form.value.version = null
    delete form.value.externalId
  }
  conflict.value = null
  emit('refresh')
}

async function save(confirmed) {
  if (locked.value || saving.value || conflict.value) return
  if (!confirmed) {
    overlaps.value = overlappingShows(props.items, form.value, editingId.value)
    if (overlaps.value.length) return
  }
  saving.value = true
  conflict.value = null
  const payload = {
    ...form.value,
    acknowledged: overlaps.value,
    ...(calendarDay.value ? { calendarDay: calendarDay.value } : {}),
    endDate: form.value.endDate || null
  }
  try {
    if (editingId.value) {
      await apiClient.put(`/booking/concerts/${editingId.value}`, payload, { handleErrorLocally: true })
    } else {
      await apiClient.post('/booking/concerts', payload, { handleErrorLocally: true })
    }
    emit('saved')
    bookingStore.showToast(bt('save'))
    closeModal()
  } catch (err) {
    if (err.response?.data?.error?.code === 'CONCERT_OVERLAP') {
      overlaps.value = err.response.data.data
      return
    }
    overlaps.value = []
    const handled = calendarDay.value
      ? await handleConflict(err, 'days', form.value.date)
      : await handleConflict(err, 'concerts', editingId.value)
    if (!handled) {
      bookingStore.showToast(err.response?.data?.error?.message || 'Save failed')
    }
  } finally {
    saving.value = false
  }
}

async function removeItem() {
  if (locked.value || saving.value || conflict.value) return
  if (!editingId.value || !window.confirm(bt('deleteShowConfirm'))) return
  saving.value = true
  try {
    const params = form.value.version !== null ? { version: form.value.version } : {}
    await apiClient.delete(`/booking/concerts/${editingId.value}`, { params, handleErrorLocally: true })
    emit('saved')
    bookingStore.showToast(bt('delete'))
    closeModal()
  } catch (err) {
    if (!await handleConflict(err, 'concerts', editingId.value)) {
      bookingStore.showToast(err.response?.data?.error?.message || 'Delete failed')
    }
  } finally {
    saving.value = false
  }
}

defineExpose({ openCreate, openEdit })
</script>

<style scoped>
.bhq-modal form { display: flex; flex-direction: column; min-height: 0; }
.overlap-show { border-left: 3px solid var(--bhq-accent); padding-left: 12px; overflow-wrap: anywhere; }
</style>
