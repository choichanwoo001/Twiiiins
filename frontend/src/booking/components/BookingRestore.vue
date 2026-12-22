<template>
  <section class="bhq-panel bhq-restore-panel" data-testid="restore-panel">
    <h2>{{ bt('restoreJson') }}</h2>
    <p>{{ bt('restoreDesc') }} {{ bt('restoreUpload') }}</p>
    <input ref="input" type="file" accept="application/json,.json" :disabled="restoring"
      :aria-label="bt('restoreJson')" @change="selectFile" data-testid="restore-file-input" />
    <button v-if="selected && !preview" type="button" class="bhq-btn" data-testid="restore-preview-btn"
      :disabled="checking" @click="checkFile">{{ bt(checking ? 'loading' : 'restorePreview') }}</button>
    <p v-if="error" role="alert">{{ bt(error) }}</p>
    <div v-if="preview" class="counts" data-testid="restore-preview-box">
      <strong>{{ bt('restoreCounts') }}</strong>
      <div>
        <span v-for="(label, key) in bookingTableLabels" :key="key" class="bhq-pill">{{ bt(label) }}: {{ preview.counts[key] }}</span>
      </div>
      <button type="button" class="bhq-btn bhq-btn-danger" :disabled="restoring" @click="confirmRestore"
        data-testid="restore-confirm-btn">{{ bt('restoreConfirm') }}</button>
    </div>
  </section>
</template>

<script setup>
import { ref } from 'vue'
import apiClient from '../../api/axios'
import { bookingTableLabels, bt } from '../i18n'
import { useBookingStore } from '../useBookingStore'

const store = useBookingStore()
const input = ref(null)
const selected = ref(null)
const checking = ref(false)
const restoring = ref(false)
const preview = ref(null)
const error = ref('')
const options = { headers: { 'Content-Type': 'application/json' }, handleErrorLocally: true }

function selectFile() {
  preview.value = null
  checking.value = false
  error.value = ''
  const file = input.value.files[0]
  selected.value = file || null
  if (file && file.size > 3 * 1024 * 1024) {
    selected.value = null
    error.value = 'restoreSize'
  }
}

function validCounts(counts) {
  const keys = Object.keys(bookingTableLabels)
  return counts && Object.keys(counts).length === keys.length &&
    keys.every(key => Number.isSafeInteger(counts[key]) && counts[key] >= 0)
}

async function checkFile() {
  const file = selected.value
  if (!file || checking.value) return
  checking.value = true
  error.value = ''
  try {
    const text = await file.text()
    if (file !== selected.value) return
    const { data } = await apiClient.post('/booking/restore/preview', text, options)
    if (file !== selected.value) return
    const counts = data?.data
    if (!data?.success || !validCounts(counts)) throw new Error()
    preview.value = { counts, text }
  } catch (err) {
    if (file === selected.value) error.value = err.response?.status === 400 ? 'restoreInvalid' : 'restoreFailed'
  } finally {
    if (file === selected.value) checking.value = false
  }
}

async function confirmRestore() {
  if (!preview.value || restoring.value) return
  restoring.value = true
  error.value = ''
  try {
    const { data } = await apiClient.post('/booking/restore', preview.value.text, options)
    if (!data?.success) throw new Error()
    const snapshot = data.data?.snapshotFile
    store.showToast(bt('restoreSuccess') + (snapshot ? ' (' + snapshot + ')' : ''))
    selected.value = null
    if (input.value) input.value.value = ''
  } catch (err) {
    error.value = err.response?.status === 400 ? 'restoreInvalid' : 'restoreFailed'
  } finally {
    preview.value = null
    restoring.value = false
  }
}
</script>

<style scoped>
h2 { margin: 0 0 8px; font-size: 17px; }
p { margin: 0 0 14px; color: var(--bhq-muted); font-size: 13px; }
input { max-width: 100%; }
button { max-width: 100%; white-space: normal; margin-top: 10px; }
[role="alert"] { color: var(--bhq-accent); margin-top: 10px; overflow-wrap: anywhere; }
.counts { margin-top: 16px; border: 1px solid var(--bhq-line); padding: 14px; border-radius: 4px; }
.counts > div { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
</style>
