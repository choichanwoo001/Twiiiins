<template>
  <div class="bhq-modal-scrim" @click.self="!busy && emit('close')" @keydown.esc="!busy && emit('close')">
    <form class="bhq-modal" role="dialog" aria-modal="true" aria-labelledby="range-heading"
      data-testid="range-modal" @submit.prevent="submit">
      <div class="bhq-modal-head">
        <h2 id="range-heading">{{ bt('rangeTitle') }}</h2>
        <button type="button" class="bhq-close-btn" :aria-label="bt('close')" :disabled="busy" @click="emit('close')">×</button>
      </div>
      <div class="bhq-modal-body">
        <ScheduleStatus inline />
        <div class="bhq-field-grid">
          <label class="bhq-field">{{ bt('rangeFrom') }}
            <input id="range-from" v-model="from" class="bhq-input" type="date" required :disabled="busy">
          </label>
          <label class="bhq-field">{{ bt('rangeTo') }}
            <input id="range-to" v-model="to" class="bhq-input" type="date" required :min="from" :disabled="busy">
          </label>
          <label class="bhq-field span-2">{{ bt('dayStatus') }}
            <select id="range-status" v-model="status" class="bhq-select" :disabled="busy">
              <option v-for="choice in choices" :key="choice" :value="choice">{{ bt('status.' + choice) }}</option>
            </select>
          </label>
        </div>
        <p class="hint">{{ bt('rangeHint') }}</p>
        <p v-if="error" role="alert">{{ bt(error) }}</p>
        <section v-if="preview" aria-live="polite" data-testid="range-summary">
          <strong>{{ bt('rangePlanned') }} · {{ count }} / {{ preview.length }} → {{ bt('status.' + status) }}</strong>
          <p v-if="changed.length" role="alert">{{ bt('rangeConflict') }} {{ changed.join(', ') }}</p>
          <details v-if="skipped.length" open>
            <summary>{{ bt('rangeSkipped') }} ({{ skipped.length }})</summary>
            <div v-for="day in skipped" :key="day.date" class="skip">
              {{ day.date }} <span>{{ bt('status.' + day.status) }}</span>
            </div>
          </details>
        </section>
      </div>
      <div class="bhq-modal-foot">
        <button type="button" class="bhq-btn" :disabled="busy" @click="emit('close')">{{ bt('cancel') }}</button>
        <button type="submit" class="bhq-btn bhq-btn-primary" data-testid="range-submit"
          :disabled="busy || locked || (preview && !count)">
          {{ bt(busy ? 'loading' : preview ? 'rangeSave' : 'rangePreview') }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import apiClient from '../../api/axios'
import { DAY_STATUS_OPTIONS } from '../calendarUtils'
import { bt } from '../i18n'
import { useBookingStore } from '../useBookingStore'
import { useRefreshStatus } from '../useScheduleRefresh'
import ScheduleStatus from './ScheduleStatus.vue'

const props = defineProps({ month: { type: String, required: true } })
const emit = defineEmits(['close', 'saved'])
const store = useBookingStore()
const { locked } = useRefreshStatus()
const choices = DAY_STATUS_OPTIONS.filter(s => !['Not specified', 'Fixed'].includes(s))
const from = ref(props.month + '-01')
const to = ref('')
const status = ref('Open')
const busy = ref(false)
const preview = ref(null)
const error = ref('')
const changed = ref([])
const skipped = computed(() => (preview.value || []).filter(d => d.status !== 'Not specified'))
const count = computed(() => (preview.value?.length || 0) - skipped.value.length)

watch([from, to, status], () => {
  preview.value = null
  error.value = ''
  changed.value = []
})

async function submit() {
  if (busy.value || locked.value || (preview.value && !count.value)) return
  const span = (Date.parse(to.value) - Date.parse(from.value)) / 86400000
  if (!Number.isFinite(span) || span < 0 || span >= 366) {
    error.value = 'rangeInvalid'
    return
  }
  error.value = ''
  busy.value = true
  const saving = Boolean(preview.value)
  const request = { from: from.value, to: to.value, status: status.value, preview: preview.value }
  try {
    const { data } = await apiClient.post('/booking/days/range' + (saving ? '' : '/preview'), request,
      { handleErrorLocally: true })
    if (saving && Number.isInteger(data.data)) {
      store.showToast(bt('rangeSaved') + ' · ' + data.data)
      emit('saved', from.value)
    } else if (!saving && Array.isArray(data.data) && data.data.length === span + 1) {
      preview.value = data.data
    } else error.value = 'rangeError'
  } catch (err) {
    const latest = err.response?.data?.data
    if (saving && err.response?.status === 409 && Array.isArray(latest)) {
      changed.value = latest.filter((d, i) => d.status !== preview.value[i]?.status ||
        d.version !== preview.value[i]?.version).map(d => d.date)
      preview.value = latest
    } else error.value = 'rangeError'
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.hint { margin: 12px 0; }
.bhq-field { min-width: 0; }
.bhq-input { min-width: 0; }
.hint, details { font-size: 14px; color: var(--bhq-muted); }
details { margin-top: 12px; }
summary { cursor: pointer; }
.skip { border-top: 1px solid var(--bhq-line); padding: 6px 0; display: flex; justify-content: space-between; }
[role="alert"] { color: var(--bhq-accent); overflow-wrap: anywhere; }
</style>
