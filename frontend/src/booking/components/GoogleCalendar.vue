<template>
  <button type="button" class="bhq-btn" data-testid="google-calendar" @click="open">Google Calendar</button>
  <dialog v-if="visible" ref="panel" aria-labelledby="google-title" @close="visible = false; stopPolling()">
    <div class="bhq-modal-head">
      <h2 id="google-title">Google Calendar</h2>
      <button type="button" class="bhq-close-btn" :aria-label="bt('close')" @click="panel.close()">×</button>
    </div>
    <div class="bhq-modal-body">
      <p v-if="message" role="alert">{{ bt(message) }}</p>
      <p v-if="!status && busy">{{ bt('loading') }}</p>
      <template v-if="status">
        <strong v-if="status.connected">{{ status.email }}</strong>
        <p v-if="!status.configured">{{ bt('googleSetup') }}</p>
        <template v-else>
          <p>{{ bt('googleDetails') }}</p>
          <p v-if="status.connected" role="status">
            <template v-if="status.failure === 'CHECK_CREATION'">{{ bt('googleCheckCreation') }}</template>
            <template v-else-if="status.failure">{{ bt(status.failure === 'RECONNECT' ? 'googleExpired' : 'googleRetry') }}</template>
            <template v-else-if="status.syncedAt">{{ bt('googleSynced') }} · {{ new Date(status.syncedAt).toLocaleString(bookingLang) }}</template>
            <template v-else>{{ bt('googlePending') }}</template>
          </p>
        </template>
        <p v-if="status.connected">{{ bt('googleKeep') }}</p>
      </template>
    </div>
    <div v-if="status?.connected || status?.configured || (!busy && !status)" class="bhq-modal-foot">
      <button v-if="!status" type="button" class="bhq-btn" @click="load">{{ bt('retrySchedule') }}</button>
      <button v-if="status?.connected" type="button" class="bhq-btn bhq-btn-danger" :disabled="busy"
        data-testid="google-disconnect" @click="disconnect">{{ bt('googleDisconnect') }}</button>
      <button v-if="status?.configured && status.failure === 'CHECK_CREATION'" type="button"
        class="bhq-btn bhq-btn-primary" :disabled="busy" data-testid="google-confirm-creation" @click="confirmCreation">
        {{ bt('googleCreateAgain') }}
      </button>
      <button v-else-if="status?.configured && (!status.connected || status.failure)" type="button"
        class="bhq-btn bhq-btn-primary" :disabled="busy" data-testid="google-connect" @click="authorize">
        {{ bt(status.connected ? 'googleReconnect' : 'googleConnect') }}
      </button>
    </div>
  </dialog>
</template>

<script setup>
import { nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import api from '../../api/axios'
import { bt, bookingLang } from '../i18n'

const route = useRoute()
const router = useRouter()
const path = '/booking/google-calendar'
const options = { handleErrorLocally: true }
const panel = ref(null)
const visible = ref(false)
const status = ref(null)
const busy = ref(false)
const message = ref('')
let timer

function stopPolling() { clearTimeout(timer) }

async function load() {
  if (busy.value) return
  busy.value = true
  try {
    const { data } = await api.get(path, options)
    if (typeof data.data?.configured !== 'boolean') throw new Error()
    status.value = data.data
    if (message.value === 'googleError') message.value = ''
    if (panel.value?.open && status.value.configured && status.value.connected && !status.value.syncedAt && !status.value.failure) {
      timer = setTimeout(load, 5000)
    }
  } catch {
    message.value = 'googleError'
  } finally {
    busy.value = false
  }
}

async function open() {
  message.value = ''
  status.value = null
  visible.value = true
  await nextTick()
  panel.value?.showModal()
  load()
}

async function authorize() {
  busy.value = true
  stopPolling()
  try {
    const { data } = await api.post(path + '/authorize', null, options)
    const url = new URL(data.data.url)
    if (url.origin !== 'https://accounts.google.com') throw new Error()
    location.assign(url.href)
  } catch {
    busy.value = false
    message.value = 'googleError'
  }
}

async function confirmCreation() {
  if (busy.value || !window.confirm(bt('googleCreateConfirm'))) return
  stopPolling()
  busy.value = true
  try {
    await api.post(path + '/confirm-creation', null, { ...options, params: { version: status.value.confirmationVersion } })
  } catch {
    message.value = 'googleError'
    return
  } finally {
    busy.value = false
  }
  await load()
}

async function disconnect() {
  if (!window.confirm(bt('googleConfirm'))) return
  stopPolling()
  busy.value = true
  try {
    const { data } = await api.delete(path, options)
    status.value = { configured: status.value.configured, connected: false }
    message.value = data.data.revoked ? 'googleRemoved' : 'googleRevoke'
  } catch {
    message.value = 'googleError'
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  const { google, ...query } = route.query
  if (!google) return
  router.replace({ query })
  open()
  if (google === 'cancelled') message.value = 'googleCancelled'
  if (google === 'failed') message.value = 'googleFailed'
  if (google === 'conflict') message.value = 'googleConflict'
})
onUnmounted(stopPolling)
</script>

<style scoped>
dialog {
  padding: 0;
  width: min(460px, calc(100vw - 28px));
  max-height: calc(100dvh - 36px);
  margin: auto;
  border: 1px solid var(--bhq-line);
  border-radius: 4px;
  color: #171514;
  background: white;
  text-align: left;
  overflow-wrap: anywhere;
}
dialog::backdrop { background: rgba(15,10,8,.55); }
dialog p { margin: 0; font-size: 15px; line-height: 1.5; }
dialog p + p, dialog strong + p { margin-top: 12px; }
dialog [role="alert"], dialog [role="status"] { color: var(--bhq-accent); }
</style>
