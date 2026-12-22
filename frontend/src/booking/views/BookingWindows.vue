<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <div class="bhq-eyebrow">{{ bt('pageEyebrow') }}</div>
        <h1>{{ bt('windowsTitle') }}</h1>
        <p>{{ bt('windowsSubtitle') }}</p>
      </div>
      <div class="bhq-head-actions">
        <button type="button" class="bhq-btn bhq-btn-primary" :disabled="locked" @click="openCreate" data-testid="add-window-btn">
          ＋ {{ bt('addWindow') }}
        </button>
      </div>
    </div>
    <ScheduleStatus inline />

    <div v-if="snapshot" class="bhq-filterbar">
      <div class="bhq-searchbox"><input v-model="search" type="search" class="bhq-input" :placeholder="bt('searchWindows')" /></div>
      <select v-model="typeFilter" class="bhq-select" :aria-label="bt('windowStatus')">
        <option value="">{{ bt('everyType') }}</option>
        <option v-for="type in types" :key="type" :value="type">{{ type }}</option>
      </select>
    </div>

    <div v-if="snapshot" class="bhq-table-wrap">
      <table class="bhq-table">
        <thead>
          <tr>
            <th>{{ bt('windowMonth') }}</th>
            <th>{{ bt('windowDates') }}</th>
            <th>{{ bt('windowStatus') }}</th>
            <th>{{ bt('windowOccasion') }}</th>
            <th>{{ bt('windowArea') }}</th>
            <th>{{ bt('windowAction') }}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="filtered.length === 0">
            <td colspan="7" style="text-align: center; color: var(--bhq-muted);">{{ bt('noResults') }}</td>
          </tr>
          <tr v-for="item in filtered" :key="item.id">
            <td :data-label="bt('windowMonth')"><span class="bhq-window-month">{{ item.month || '—' }}</span></td>
            <td :data-label="bt('windowDates')"><strong>{{ item.dates }}</strong></td>
            <td :data-label="bt('windowStatus')">
              <span class="bhq-pill" :class="statusPillClass(item.status)">{{ item.status }}</span>
            </td>
            <td :data-label="bt('windowOccasion')">{{ item.occasion || '—' }}</td>
            <td :data-label="bt('windowArea')">{{ item.area || '—' }}</td>
            <td :data-label="bt('windowAction')">{{ item.action || '—' }}</td>
            <td>
              <button type="button" class="bhq-btn bhq-btn-sm" :disabled="locked" @click="openEdit(item)">{{ bt('edit') }}</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <ScheduleStatus v-if="!locked" />

    <div v-if="modalOpen" class="bhq-modal-scrim" @click.self="closeModal">
      <div class="bhq-modal" role="dialog" aria-modal="true" data-testid="window-modal">
        <div class="bhq-modal-head">
          <div>
            <small>{{ editingId ? bt('editRecord') : bt('createRecord') }}</small>
            <h2>{{ editingId ? bt('edit') : bt('addWindow') }}</h2>
          </div>
          <button type="button" class="bhq-close-btn" :aria-label="bt('close')" @click="closeModal">×</button>
        </div>
        <form @submit.prevent="save">
          <div class="bhq-modal-body">
            <ScheduleStatus inline />
            <ConflictBanner
              :visible="Boolean(conflict)" :state="conflict?.state" @retry="lookup"
              @load-latest="applyConflictLatest"
              @cancel-edit="closeModal"
            />
            <div class="bhq-field-grid">
              <div class="bhq-field">
                <label for="bw-month">{{ bt('windowMonth') }}</label>
                <input id="bw-month" v-model="form.month" type="text" class="bhq-input" placeholder="e.g. 2027-05" />
              </div>
              <div class="bhq-field">
                <label for="bw-dates">{{ bt('windowDates') }}</label>
                <input id="bw-dates" v-model="form.dates" type="text" class="bhq-input" required />
              </div>
              <div class="bhq-field">
                <label for="bw-status">{{ bt('windowStatus') }}</label>
                <select id="bw-status" v-model="form.status" class="bhq-select">
                  <option value="Tour open">Tour open</option>
                  <option value="Open">Open</option>
                  <option value="Festival target">Festival target</option>
                  <option value="Hold">Hold</option>
                  <option value="Fixed">Fixed</option>
                </select>
              </div>
              <div class="bhq-field">
                <label for="bw-area">{{ bt('windowArea') }}</label>
                <input id="bw-area" v-model="form.area" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label for="bw-occasion">{{ bt('windowOccasion') }}</label>
                <input id="bw-occasion" v-model="form.occasion" type="text" class="bhq-input" />
              </div>
              <div class="bhq-field span-2">
                <label for="bw-action">{{ bt('windowAction') }}</label>
                <textarea id="bw-action" v-model="form.action" rows="3" class="bhq-textarea"></textarea>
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
              <button type="button" class="bhq-btn" @click="closeModal">{{ bt('cancel') }}</button>
              <button type="submit" class="bhq-btn bhq-btn-primary" :disabled="saving || locked || Boolean(conflict)" data-testid="window-save-btn">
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
import { useScheduleConflict } from '../useScheduleConflict'
import ScheduleStatus from '../components/ScheduleStatus.vue'
import { ref, computed, watch } from 'vue'
import { readSchedule, useScheduleRefresh } from '../useScheduleRefresh'
import { useRoute, useRouter } from 'vue-router'
import apiClient from '../../api/axios'
import { bt } from '../i18n'
import { useBookingStore } from '../useBookingStore'
import ConflictBanner from '../components/ConflictBanner.vue'
import { statusPillClass } from '../calendarUtils'

const route = useRoute()
const router = useRouter()
const bookingStore = useBookingStore()
const { snapshot, locked, refresh: load } = useScheduleRefresh(() => readSchedule('windows'))
const items = computed(() => snapshot.value || [])
const search = ref('')
const typeFilter = ref('')
const types = computed(() => [...new Set(items.value.map(item => item.status).filter(Boolean))])
const modalOpen = ref(false)
const editingId = ref(null)
const saving = ref(false)
const { conflict, handleConflict, lookup } = useScheduleConflict()
const form = ref(emptyForm())

function emptyForm() {
  return { month: '', dates: '', status: 'Tour open', occasion: '', area: '', action: '', version: null }
}

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return items.value.filter((item) =>
    (!typeFilter.value || typeFilter.value === item.status) &&
    [item.month, item.dates, item.status, item.occasion, item.area, item.action]
      .some((v) => String(v || '').toLowerCase().includes(q))
  )
})

function openCreate() {
  editingId.value = null
  conflict.value = null
  form.value = emptyForm()
  modalOpen.value = true
}

function populateForm(item) {
  form.value = {
    month: item.month || '',
    dates: item.dates || '',
    status: item.status || 'Tour open',
    occasion: item.occasion || '',
    area: item.area || '',
    action: item.action || '',
    version: item.version ?? null
  }
}

function openEdit(item) {
  editingId.value = item.id
  conflict.value = null
  populateForm(item)
  modalOpen.value = true
}

function closeModal() {
  modalOpen.value = false
  conflict.value = null
}

function applyConflictLatest() {
  const latest = conflict.value.latest
  if (latest) populateForm(latest)
  else {
    editingId.value = null
    form.value.version = null
  }
  conflict.value = null
  load()
}

async function save() {
  if (locked.value || saving.value || conflict.value) return
  const draft = form.value
  saving.value = true
  conflict.value = null
  try {
    if (editingId.value) {
      await apiClient.put(`/booking/windows/${editingId.value}`, form.value, { handleErrorLocally: true })
    } else {
      await apiClient.post('/booking/windows', form.value, { handleErrorLocally: true })
    }
    await load()
    if (form.value !== draft) return
    bookingStore.showToast('Saved')
    closeModal()
  } catch (err) {
    if (modalOpen.value && form.value === draft && !await handleConflict(err, 'windows', editingId.value)) {
      bookingStore.showToast(err.response?.data?.error?.message || 'Save failed')
    }
  } finally {
    saving.value = false
  }
}

async function removeItem() {
  if (locked.value || saving.value || conflict.value) return
  if (!editingId.value) return
  const draft = form.value
  saving.value = true
  try {
    await apiClient.delete(`/booking/windows/${editingId.value}`, {
      params: form.value.version != null ? { version: form.value.version } : undefined,
      handleErrorLocally: true
    })
    await load()
    if (form.value !== draft) return
    bookingStore.showToast('Deleted')
    closeModal()
  } catch (err) {
    if (modalOpen.value && form.value === draft && !await handleConflict(err, 'windows', editingId.value)) {
      bookingStore.showToast(err.response?.data?.error?.message || 'Delete failed')
    }
  } finally {
    saving.value = false
  }
}

function checkQueryOpen() {
  if (route.query.new === '1') {
    openCreate()
    router.replace({ path: route.path })
  }
}

watch([() => route.query, locked], () => {
  if (!locked.value) checkQueryOpen()
}, { flush: 'post' })
</script>
