<template>
  <div v-if="visible" class="bhq-conflict-box" role="alert" data-testid="conflict-banner">
    <strong>{{ bt('conflictTitle') }}</strong>
    <p style="margin: 0; font-size: 12px;">{{ bt('conflictBody') }}</p>
    <div class="bhq-conflict-actions">
      <button type="button" class="bhq-btn bhq-btn-primary bhq-btn-sm" @click="$emit('load-latest')" data-testid="conflict-load-latest-btn">
        {{ bt('loadLatest') }}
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
  visible: { type: Boolean, default: false }
})

defineEmits(['load-latest', 'cancel-edit'])
</script>
