<template>
  <div v-show="open || unread || failed || items.length" ref="root" class="inbox" @keydown.esc="close" @focusout="leave">
    <button type="button" ref="toggle" class="bell bhq-btn bhq-btn-sm" :aria-expanded="open"
      :aria-label="bt('notifications') + ' · ' + unread" data-testid="inbox-toggle" @click="togglePanel">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 8H4c0-2 2-3 2-8ZM10 20a2.4 2.4 0 0 0 4 0" />
      </svg>
      <span v-if="unread" class="badge">{{ unread > 99 ? '99+' : unread }}</span>
    </button>
    <section v-if="open" class="panel" :style="{ '--panel-top': panelTop }" data-testid="inbox-panel" :aria-label="bt('notifications')">
      <header>
        <strong>{{ bt('notifications') }}</strong>
        <button v-if="!store.isImpersonating && unread && items.length" class="bhq-text-link" type="button"
          :disabled="marking" data-testid="read-all" @click="mark(items[0].id, true)">{{ bt('markAllRead') }}</button>
      </header>
      <div v-if="failed" role="alert">
        {{ bt('inboxError') }}
        <button type="button" class="bhq-text-link" @click="refresh">{{ bt('retrySchedule') }}</button>
      </div>
      <p v-else-if="!items.length">{{ bt(loading ? 'loading' : 'inboxEmpty') }}</p>
      <button v-for="item in items" :key="item.id" class="entry" :class="{ fresh: !item.seen }"
        type="button" :disabled="marking" @click="visit(item)">
        <small>{{ item.author }} · {{ formatTime(item.occurredAt) }}</small>
        <b>{{ bt('notice.' + item.kind) }}<template v-if="item.title"> · {{ item.title }}</template></b>
        <span>
          <template v-if="item.kind === 'MOVED'">{{ dates(item.previousDate, item.previousEnd) }} → </template>
          {{ dates(item.startDate, item.endDate) }}
          <template v-if="item.kind === 'AVAILABILITY'">
            · {{ bt('status.' + item.status) }}
            <template v-if="item.changedDays > 1 || item.startDate !== item.endDate">
              · {{ bt('rangeChanges') }} {{ item.changedDays }}
            </template>
          </template>
        </span>
      </button>
    </section>
  </div>
</template>

<script setup>
import { ref, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import apiClient from '../../api/axios'
import { bt, bookingLang } from '../i18n'
import { useBookingStore } from '../useBookingStore'

const store = useBookingStore()
const router = useRouter()
const route = useRoute()
const open = ref(false)
const panelTop = ref('16vh')
const toggle = ref(null)
const root = ref(null)
const items = ref([])
const unread = ref(0)
const loading = ref(false)
const failed = ref(false)
const marking = ref(false)
let request = 0

function dates(from, to) {
  return to && from !== to ? from + ' – ' + to : from
}

function formatTime(iso) {
  return new Date(iso).toLocaleString(bookingLang.value, { dateStyle: 'medium', timeStyle: 'short' })
}

async function refresh() {
  const id = ++request
  loading.value = true
  try {
    const { data } = await apiClient.get('/booking/notifications', { handleErrorLocally: true })
    if (id !== request) return
    if (!Array.isArray(data.data?.items) || !Number.isInteger(data.data.unread)) throw new Error('Invalid inbox')
    items.value = data.data.items
    unread.value = data.data.unread
    failed.value = false
  } catch {
    if (id === request) failed.value = true
  } finally {
    if (id === request) loading.value = false
  }
}

async function mark(id, all) {
  if (store.isImpersonating || marking.value) return
  marking.value = true
  try {
    await apiClient.put(`/booking/notifications/${id}/read`, null, { params: { all }, handleErrorLocally: true })
    await refresh()
  } catch {
    failed.value = true
  } finally {
    marking.value = false
  }
}

async function visit(item) {
  if (!item.seen && !store.isImpersonating) await mark(item.id, false)
  if (item.kind === 'DELETED') return
  open.value = false
  const query = { day: item.startDate, notice: item.id, _t: Date.now() }
  if (item.kind === 'AVAILABILITY') query.availability = '1'
  router.push({ name: 'BookingCalendar', query })
}

async function togglePanel() {
  open.value = !open.value
  if (open.value) {
    await nextTick()
    if (!toggle.value || !open.value) return
    toggle.value.focus()
    panelTop.value = Math.round(toggle.value.getBoundingClientRect().bottom + 8) + 'px'
    refresh()
  }
}

function close() {
  open.value = false
  toggle.value?.focus()
}

function leave(event) {
  if (event.relatedTarget && !root.value?.contains(event.relatedTarget)) open.value = false
}

function outside(event) {
  if (!root.value?.contains(event.target)) open.value = false
}

function visible() {
  if (document.visibilityState === 'visible') refresh()
}

watch(() => route.fullPath, () => {
  open.value = false
  refresh()
})
onMounted(() => {
  refresh()
  document.addEventListener('visibilitychange', visible)
  document.addEventListener('pointerdown', outside)
})
onUnmounted(() => {
  request++
  document.removeEventListener('visibilitychange', visible)
  document.removeEventListener('pointerdown', outside)
})
defineExpose({ refresh, togglePanel })
</script>

<style scoped>
.inbox { position: relative; }
.bell { position: relative; min-width: 36px; min-height: 36px; }
.badge {
  position: absolute; top: -6px; right: -6px; min-width: 17px; padding: 1px 4px;
  background: var(--bhq-accent); color: white; border-radius: 12px; font: 600 11px/15px system-ui;
}
.panel {
  position: absolute; z-index: 60; top: calc(100% + 10px); right: 0;
  width: min(370px, calc(100vw - 28px)); max-height: min(480px, 65dvh); overflow-y: auto;
  border: 1px solid var(--bhq-line); border-radius: 6px; background: white;
  box-shadow: 0 10px 34px #2718121f; font-size: 14px;
}
.panel header, .panel p, .panel [role="alert"] { padding: 14px; margin: 0; }
.panel header { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.panel .bhq-text-link { border: 0; padding: 4px 0; background: transparent; }
.entry {
  display: grid; gap: 4px; padding: 12px 14px; width: 100%; text-align: left;
  border: 0; border-top: 1px solid var(--bhq-line); background: white; font: inherit;
  overflow-wrap: anywhere; cursor: pointer; color: inherit;
}
.entry.fresh { box-shadow: inset 3px 0 var(--bhq-accent); background: #fcf7f5; }
.entry:hover { background: var(--bhq-subtle); }
.entry small, .entry span { color: var(--bhq-muted); }
@media (max-width: 760px) {
  .panel {
    position: fixed;
    inset: min(var(--panel-top), 50dvh) 14px auto;
    max-height: calc(92dvh - min(var(--panel-top), 50dvh));
  }
}
</style>
