<template>
  <div v-if="form" class="bhq-modal-scrim" @click.self="close">
    <div class="bhq-modal" role="dialog" aria-modal="true">
      <div class="bhq-modal-head">
        <div>
          <small>{{ bt(editing ? 'editRecord' : 'createRecord') }}</small>
          <h2>{{ editing ? bt('edit') : createTitle }}</h2>
        </div>
        <button type="button" class="bhq-close-btn" :aria-label="bt('close')" @click="close">×</button>
      </div>
      <form @submit.prevent="persist('save')">
        <div class="bhq-modal-body">
          <ConflictBanner :visible="Boolean(latest)" @load-latest="open(latest)" @cancel-edit="close" />
          <div class="bhq-field-grid">
            <slot :form="form" />
          </div>
        </div>
        <div class="bhq-modal-foot">
          <div>
            <button v-if="editing" type="button" class="bhq-btn bhq-btn-danger" :disabled="saving"
              @click="persist('delete')">{{ bt('delete') }}</button>
          </div>
          <div style="display: flex; gap: 8px;">
            <button type="button" class="bhq-btn" @click="close">{{ bt('cancel') }}</button>
            <button type="submit" class="bhq-btn bhq-btn-primary" :disabled="saving">{{ bt('save') }}</button>
          </div>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import apiClient from '../../api/axios'
import { bt } from '../i18n'
import { useBookingStore } from '../useBookingStore'
import ConflictBanner from './ConflictBanner.vue'

const props = defineProps({
  resource: { type: String, required: true },
  createTitle: { type: String, required: true },
  defaults: { type: Object, required: true },
  reload: { type: Function, required: true }
})
const store = useBookingStore()
const form = ref(null)
const editing = computed(() => form.value?.id != null)
const latest = ref(null)
const saving = ref(false)

function open(record) {
  form.value = record ? { ...record } : { ...props.defaults, version: null }
  latest.value = null
}

function close() {
  form.value = null
  latest.value = null
}

async function persist(action) {
  if (saving.value || !form.value) return
  const draft = form.value
  const path = '/booking/' + props.resource
  const options = { handleErrorLocally: true }
  saving.value = true
  // Keep the last conflict available if a retry fails before returning a newer record.
  try {
    if (action === 'delete') {
      await apiClient.delete(path + '/' + draft.id, { ...options, params: { version: draft.version } })
    } else if (editing.value) {
      await apiClient.put(path + '/' + draft.id, draft, options)
    } else {
      await apiClient.post(path, draft, options)
    }
    // A completed write always invalidates the list, even if the user opened another draft.
    await props.reload()
    if (draft !== form.value) return
    if (action === 'save') store.showToast(bt('recordSaved'))
    close()
  } catch (err) {
    if (draft !== form.value) return
    const response = err.response
    if (response?.status === 409 && response.data?.data) {
      latest.value = response.data.data
    } else {
      store.showToast(response?.data?.error?.message || bt(action === 'delete' ? 'recordDeleteFailed' : 'recordSaveFailed'))
    }
  } finally {
    saving.value = false
  }
}

defineExpose({ open })
</script>
