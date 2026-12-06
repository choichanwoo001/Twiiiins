<template>
  <header class="topbar">
    <div class="left">
      <span class="wordmark">TWIIIINS STUDIO</span>
      <span class="domain">studio.twiiiins.com</span>

      <span class="lock-pill" :class="{ locked: lock.locked }">
        <span class="dot"></span>
        <span v-if="lock.locked">작업 잠금 활성 · {{ lock.lock?.owner }}</span>
        <span v-else>대기 중 · 새 작업 시작 가능</span>
      </span>
    </div>

    <div class="right">
      <button v-if="activeJob" class="btn-ghost" @click="$emit('new-job')" :disabled="lock.locked" :title="lock.locked ? '진행 중인 작업을 완료하거나 취소한 뒤 새 작업을 시작할 수 있어요' : ''">
        + 새 작업
      </button>

      <button
        v-if="user.role === 'DEVELOPER' && lock.locked"
        class="btn-warn"
        @click="$emit('force-unlock')"
      >
        잠금 강제 해제
      </button>

      <span class="user-badge" :class="{ dev: user.role === 'DEVELOPER' }">
        {{ user.displayName }} · {{ user.role === 'DEVELOPER' ? '개발자' : '편집자' }}
      </span>

      <button class="btn-ghost" @click="$emit('logout')">로그아웃</button>
    </div>
  </header>
</template>

<script setup>
defineProps({
  user: { type: Object, required: true },
  lock: { type: Object, required: true },
  activeJob: { type: Object, default: null }
});
defineEmits(['logout', 'force-unlock', 'new-job']);
</script>

<style scoped>
.topbar {
  height: 52px;
  padding: 0 18px;
  background: var(--obs-surface);
  border-bottom: 1px solid var(--obs-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
}
.left,
.right {
  display: flex;
  align-items: center;
  gap: 10px;
}
.wordmark {
  font-family: 'Jost', sans-serif;
  font-size: 13px;
  letter-spacing: 0.2em;
  color: var(--obs-text);
}
.domain {
  font-size: 11px;
  color: var(--obs-subtle);
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--obs-border);
}
.lock-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--obs-muted);
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--obs-bg);
  border: 1px solid var(--obs-border);
}
.lock-pill .dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--obs-subtle);
}
.lock-pill.locked {
  color: var(--obs-bronze);
  border-color: rgba(196, 164, 132, 0.35);
  background: var(--obs-bronze-soft);
}
.lock-pill.locked .dot {
  background: var(--obs-bronze);
}
.user-badge {
  font-size: 11.5px;
  color: var(--obs-muted);
  padding: 4px 9px;
  border-radius: var(--radius-sm);
  background: var(--obs-bg);
  border: 1px solid var(--obs-border);
}
.user-badge.dev {
  color: var(--obs-warning);
  border-color: rgba(245, 158, 11, 0.35);
}
.btn-ghost {
  background: transparent;
  border: 1px solid var(--obs-border);
  color: var(--obs-muted);
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  transition: all 0.15s;
}
.btn-ghost:hover:not(:disabled) {
  color: var(--obs-text);
  border-color: var(--obs-border-strong);
  background: var(--obs-elevated);
}
.btn-ghost:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.btn-warn {
  background: rgba(245, 158, 11, 0.14);
  border: 1px solid rgba(245, 158, 11, 0.4);
  color: var(--obs-warning);
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  font-weight: 500;
}
</style>
