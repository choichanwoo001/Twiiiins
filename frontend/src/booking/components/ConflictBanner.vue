<template>
  <div v-if="visible" class="bhq-conflict-box" role="alert" data-testid="conflict-banner">
    <strong>{{ bt('conflictTitle') }}</strong>
    <p style="margin: 0; font-size: 12px;">{{ bt(messages[state]) }}</p>
    <div class="bhq-conflict-actions">
      <button v-if="state !== 'checking'" type="button" class="bhq-btn bhq-btn-primary bhq-btn-sm"
        @click="state === 'unavailable' ? $emit('retry') : $emit('load-latest')" data-testid="conflict-load-latest-btn">
        {{ bt(state === 'missing' ? 'useAsNew' : 'loadLatest') }}
      </button>
      <button type="button" class="bhq-btn bhq-btn-sm" @click="$emit('cancel-edit')" data-testid="conflict-cancel-btn">
        {{ bt('cancelEdit') }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { bt } from '../i18n'

defineProps({
  state: { type: String, default: 'latest' },
  visible: { type: Boolean, default: false }
})

const messages = { latest: 'conflictBody', missing: 'conflictMissing', checking: 'conflictChecking', unavailable: 'conflictUnavailable' }
defineEmits(['load-latest', 'cancel-edit', 'retry'])
</script>
