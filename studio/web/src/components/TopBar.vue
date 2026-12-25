<template>
  <header class="topbar">
    <div class="left">
      <span class="wordmark">TWIIIINS STUDIO</span>

      <span class="lock-pill" :class="{ locked: lock.locked }">
        <span class="dot"></span>
        <span v-if="lock.locked">진행 중 · {{ lock.lock?.owner }}</span>
        <span v-else>대기 중 · 새 작업 시작 가능</span>
      </span>
    </div>

    <div class="right">
      <span v-if="user.email" class="identity" :title="user.email">관리자 · {{ user.email }}</span>
      <button class="btn-ghost" @click="$emit('history')">작업 이력</button>
      <button v-if="activeJob" class="btn-ghost" @click="$emit('new-job')" :disabled="lock.locked" :title="lock.locked ? '진행 중인 작업을 완료하거나 취소한 뒤 새 작업을 시작할 수 있어요' : ''">
        + 새 작업
      </button>

      <button
        v-if="user.role === 'DEVELOPER' && lock.locked && !lock.job?.workflow"
        class="btn-warn"
        @click="$emit('force-unlock')"
      >
        잠금 강제 해제
      </button>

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
defineEmits(['history','logout', 'force-unlock', 'new-job']);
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
.identity {
  font-size: 12px;
  color: var(--obs-muted);
  max-width: 24vw;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wordmark {
  font-family: 'Jost', sans-serif;
  font-size: 13px;
  letter-spacing: 0.2em;
  color: var(--obs-text);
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
@media(max-width:760px) { .lock-pill,.identity{display:none} .wordmark{font-size:10px} .topbar{padding:0 8px} .right{gap:4px} .btn-ghost{padding:5px;white-space:nowrap} }
</style>
