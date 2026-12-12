<template>
  <div v-if="!inline || failed || loading" class="schedule-status" :class="{ failed }" aria-live="polite">
    <span v-if="loading">{{ bt('loading') }}</span>
    <span v-else-if="failed" role="alert">{{ bt(lastUpdated ? 'scheduleStale' : 'scheduleFailed') }}</span>
    <span v-if="lastUpdated">
      {{ bt('lastUpdated') }}
      <time :datetime="lastUpdated.toISOString()">{{ lastUpdated.toLocaleTimeString(bookingLang, { hour: '2-digit', minute: '2-digit', hour12: false }) }}</time>
    </span>
    <button type="button" class="bhq-btn bhq-btn-sm" data-testid="schedule-refresh" :disabled="loading" @click="refreshBoth">
      {{ bt(failed ? 'retrySchedule' : 'refreshSchedule') }}
    </button>
  </div>
</template>

<script setup>
import { inject } from 'vue'
import { bt, bookingLang } from '../i18n'
import { useRefreshStatus } from '../useScheduleRefresh'

defineProps({ inline: Boolean })
const { loading, failed, lastUpdated, refresh } = useRefreshStatus()
const refreshInbox = inject('refreshBookingInbox', () => {})
function refreshBoth() {
  refresh()
  refreshInbox()
}
</script>

<style scoped>
.schedule-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px 12px;
  margin-bottom: 14px;
  color: var(--bhq-muted);
  font-size: 13px;
}
.failed {
  background: var(--bhq-accent-soft);
  color: var(--bhq-accent);
  padding: 12px;
  border-left: 3px solid currentColor;
}
.failed [role="alert"] { margin-right: auto; }
</style>
