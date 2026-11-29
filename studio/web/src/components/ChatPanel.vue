<template>
  <aside class="chat-pane">
    <!-- Thread Header -->
    <div class="pane-header">
      <div>
        <div class="pane-title">
          {{ activeJob ? jobTitle : '새 수정 요청' }}
        </div>
        <div class="pane-sub">
          <template v-if="activeJob">
            상태: {{ statusLabel(activeJob.status) }}
            <span v-if="activeJob.pathType === 'PATH_2_FEATURE' && activeJob.status === 'CLARIFYING'">
              · 구체화 {{ activeJob.clarifyTurns }}/5회
            </span>
            <span v-if="activeJob.pathType === 'PATH_2_FEATURE' && activeJob.status === 'PROTOTYPE_REVIEW'">
              · 프로토타입 {{ activeJob.prototypeTurns }}/5회
            </span>
          </template>
          <template v-else>
            오른쪽 화면에서 요소를 태그하거나 바꾸고 싶은 내용을 말해 주세요.
          </template>
        </div>
      </div>

      <div class="header-actions">
        <button v-if="activeJob && !isTerminal" class="btn-subtle" @click="$emit('escalate')">
          개발자 문의
        </button>
        <button v-if="activeJob && !isTerminal" class="btn-subtle" @click="$emit('cancel')">
          취소
        </button>
      </div>
    </div>

    <!-- Developer-only technical strip -->
    <div v-if="user.role === 'DEVELOPER' && activeJob?.technicalSpec" class="dev-strip">
      <strong>DEV</strong>
      <span>{{ activeJob.technicalSpec }}</span>
    </div>

    <!-- Message & Workflow Stream -->
    <div class="stream">
      <div v-if="!activeJob" class="empty-guide">
        <div class="guide-badge">TWIIIINS AI EDITOR</div>
        <p>
          오른쪽 화면의 <strong>[요소 선택 모드]</strong>로 제목·버튼·공연 카드를 최대 5개까지 클릭해 태그한 뒤
          자연어로 요청해 보세요.
        </p>
        <div class="sample-list">
          <button @click="quickStart('공연 페이지 제목을 조금 더 강조하고 여백을 넓혀줘')">
            UI 수정 예시 · 제목 강조 및 여백 조정
          </button>
          <button @click="quickStart('공연 페이지 상단에 다음 공연 알림 신청 배너를 새로 추가하고 싶어요')">
            기능 추가 예시 · 공연 알림 배너 프로토타입
          </button>
        </div>
      </div>

      <template v-else>
        <div
          v-for="msg in activeJob.messages"
          :key="msg.id"
          class="msg-row"
          :class="msg.sender"
        >
          <div class="bubble">
            <div class="msg-text">{{ msg.text }}</div>
            <div v-if="msg.chips && activeJob.status === 'CLARIFYING'" class="chip-group">
              <button
                v-for="chip in msg.chips"
                :key="chip"
                class="quick-chip"
                @click="$emit('advance-prototype', chip)"
              >
                {{ chip }}
              </button>
            </div>
          </div>
        </div>

        <!-- Path 2 Prototype Action Card -->
        <div v-if="activeJob.status === 'PROTOTYPE_REVIEW'" class="action-card">
          <div class="card-head">인터랙티브 프로토타입 확인</div>
          <p class="card-desc">오른쪽 샌드박스 화면에서 시안을 눌러보신 뒤 다음 단계로 진행해 주세요.</p>
          <button class="btn-bronze full" @click="$emit('advance-plan')">
            이 시안으로 수정 계획서 보기
          </button>
        </div>

        <!-- Non-dev 4-section Modification Plan Card -->
        <div v-if="activeJob.status === 'PLAN_REVIEW' && activeJob.modificationPlan" class="action-card highlight">
          <div class="card-head">수정 계획서 (최종 확인)</div>
          <dl class="plan-list">
            <dt>1. 무엇이 바뀌나요?</dt>
            <dd>{{ activeJob.modificationPlan.whatChanges }}</dd>
            <dt>2. 어느 화면에 적용되나요?</dt>
            <dd>{{ activeJob.modificationPlan.targetScreens }}</dd>
            <dt>3. 기존 데이터·기능에 영향이 있나요?</dt>
            <dd>{{ activeJob.modificationPlan.impactNotice }}</dd>
            <dt>4. 프로토타입 요약</dt>
            <dd>{{ activeJob.modificationPlan.prototypeSummary }}</dd>
          </dl>
          <button class="btn-bronze full" @click="$emit('approve-plan')">
            계획 승인하고 구현 시작하기
          </button>
        </div>

        <!-- Preview Ready Card -->
        <div v-if="activeJob.status === 'PREVIEW_READY'" class="action-card highlight">
          <div class="card-head">프리뷰 최종 승인</div>
          <p class="card-desc">
            오른쪽 프리뷰에서 PC와 모바일 화면을 확인해 주세요. 승인하면 운영 사이트(twiiiins.com)에 반영되고 3분간 자동 감시가 시작됩니다.
          </p>
          <button class="btn-bronze full" @click="$emit('approve-preview')">
            프리뷰 승인하고 바로 운영 배포
          </button>
        </div>

        <!-- Waiting Developer Approval (Destructive Guardrail) -->
        <div v-if="activeJob.status === 'WAITING_DEV_APPROVAL'" class="action-card warn">
          <div class="card-head">개발자 승인 대기 중</div>
          <p class="card-desc">
            파괴적 작업(스키마·보안·배포·대량 변경 또는 AI 위험 감지)으로 분류되어 자동 배포가 보류되었습니다.
          </p>
          <button v-if="user.role === 'DEVELOPER'" class="btn-bronze full" @click="$emit('dev-approve')">
            개발자 권한으로 diff 확인 및 배포 승인
          </button>
        </div>

        <!-- Deployed Card with Instant Rollback -->
        <div v-if="activeJob.status === 'DEPLOYED'" class="action-card success">
          <div class="card-head">운영 사이트 반영 완료</div>
          <p class="card-desc">twiiiins.com에 반영되었으며 3분간 자동 헬스체크 감시가 실행됩니다.</p>
          <button class="btn-danger-outline full" @click="$emit('rollback')">
            문제가 보이나요? 이전 버전으로 바로 되돌리기
          </button>
        </div>
      </template>
    </div>

    <!-- Element Tags Tray (max 5) -->
    <div class="tag-tray">
      <div class="tray-head">
        <span>선택된 요소 태그 <strong>({{ tags.length }}/5)</strong></span>
        <button v-if="tags.length" class="link-btn" @click="$emit('clear-tags')">모두 지우기</button>
      </div>
      <div class="tag-list">
        <span v-if="!tags.length" class="tray-empty">
          오른쪽 화면에서 요소를 클릭하면 여기에 태그됩니다.
        </span>
        <span v-for="t in tags" :key="t.id" class="tag-chip" :class="{ db: t.isDbBound }">
          {{ t.label }}
          <button @click="$emit('remove-tag', t.id)">×</button>
        </span>
      </div>
    </div>

    <!-- Chat Input -->
    <form class="composer" @submit.prevent="submit">
      <input
        v-model="draft"
        type="text"
        :placeholder="activeJob && !isTerminal ? '추가 수정 사항을 말씀해 주세요...' : '바꾸고 싶은 내용을 편하게 말씀해 주세요...'"
        :disabled="busy || (activeJob && isTerminal)"
      />
      <button type="submit" class="btn-bronze" :disabled="busy || !draft.trim() || (activeJob && isTerminal)">
        전송
      </button>
    </form>
  </aside>
</template>

<script setup>
import { ref, computed } from 'vue';

const props = defineProps({
  user: { type: Object, required: true },
  activeJob: { type: Object, default: null },
  tags: { type: Array, default: () => [] },
  busy: { type: Boolean, default: false }
});

const emit = defineEmits([
  'submit-text',
  'remove-tag',
  'clear-tags',
  'advance-prototype',
  'advance-plan',
  'approve-plan',
  'approve-preview',
  'dev-approve',
  'rollback',
  'escalate',
  'cancel'
]);

const draft = ref('');

const TERMINAL = new Set(['DEPLOYED', 'ROLLED_BACK', 'CANCELLED', 'EXPIRED', 'ESCALATED']);
const isTerminal = computed(() => props.activeJob && TERMINAL.has(props.activeJob.status));

const jobTitle = computed(() => {
  if (!props.activeJob) return '';
  const map = {
    PATH_0_CONTENT: '콘텐츠 즉시 수정 (경로 0)',
    PATH_1_UI: 'UI/UX 수정 (경로 1)',
    PATH_2_FEATURE: '신규 기능·화면 추가 (경로 2)'
  };
  return map[props.activeJob.pathType] || '수정 작업';
});

function statusLabel(status) {
  const labels = {
    LOCKED_RECEIVED: '접수됨',
    CLARIFYING: '요청 구체화 중',
    PROTOTYPE_REVIEW: '프로토타입 확인',
    PLAN_REVIEW: '수정 계획서 승인 대기',
    PREVIEW_READY: '프리뷰 승인 대기',
    WAITING_DEV_APPROVAL: '개발자 승인 대기',
    DEPLOYED: '운영 반영 완료',
    ROLLED_BACK: '롤백 완료',
    ESCALATED: '개발자 문의 전달됨',
    CANCELLED: '취소됨',
    EXPIRED: '24시간 만료됨'
  };
  return labels[status] || status;
}

function quickStart(text) {
  emit('submit-text', text);
}

function submit() {
  const text = draft.value.trim();
  if (!text) return;
  draft.value = '';
  emit('submit-text', text);
}
</script>

<style scoped>
.chat-pane {
  display: flex;
  flex-direction: column;
  background: var(--obs-surface);
  border-right: 1px solid var(--obs-border);
  min-height: 0;
}
.pane-header {
  padding: 14px 16px;
  border-bottom: 1px solid var(--obs-border);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}
.pane-title {
  font-weight: 600;
  font-size: 13px;
}
.pane-sub {
  font-size: 11.5px;
  color: var(--obs-muted);
  margin-top: 2px;
}
.header-actions {
  display: flex;
  gap: 6px;
}
.btn-subtle {
  background: transparent;
  border: 1px solid var(--obs-border);
  color: var(--obs-muted);
  font-size: 11.5px;
  padding: 4px 9px;
  border-radius: var(--radius-sm);
}
.btn-subtle:hover {
  color: var(--obs-text);
  border-color: var(--obs-border-strong);
}
.dev-strip {
  padding: 7px 16px;
  background: rgba(245, 158, 11, 0.08);
  border-bottom: 1px solid rgba(245, 158, 11, 0.25);
  font-size: 11px;
  color: var(--obs-warning);
  display: flex;
  gap: 8px;
  font-family: ui-monospace, SFMono-Regular, monospace;
}
.stream {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.empty-guide {
  padding: 18px;
  border: 1px solid var(--obs-border);
  border-radius: var(--radius-md);
  background: var(--obs-bg);
}
.guide-badge {
  font-family: 'Jost', sans-serif;
  font-size: 10.5px;
  letter-spacing: 0.18em;
  color: var(--obs-bronze);
  margin-bottom: 8px;
}
.empty-guide p {
  margin: 0 0 14px;
  color: var(--obs-muted);
  font-size: 12.5px;
}
.sample-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sample-list button {
  text-align: left;
  padding: 9px 12px;
  background: var(--obs-surface);
  border: 1px solid var(--obs-border);
  border-radius: var(--radius-sm);
  color: var(--obs-text);
  font-size: 12px;
  transition: border-color 0.15s;
}
.sample-list button:hover {
  border-color: var(--obs-bronze);
}
.msg-row {
  display: flex;
}
.msg-row.user {
  justify-content: flex-end;
}
.bubble {
  max-width: 88%;
  padding: 10px 13px;
  border-radius: var(--radius-md);
  font-size: 12.5px;
  line-height: 1.55;
}
.msg-row.user .bubble {
  background: var(--obs-bronze);
  color: #111113;
  font-weight: 500;
}
.msg-row.ai .bubble {
  background: var(--obs-elevated);
  border: 1px solid var(--obs-border);
  color: var(--obs-text);
}
.chip-group {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.quick-chip {
  text-align: left;
  padding: 7px 10px;
  border-radius: var(--radius-sm);
  background: var(--obs-bg);
  border: 1px solid var(--obs-border-strong);
  color: var(--obs-text);
  font-size: 12px;
}
.quick-chip:hover {
  border-color: var(--obs-bronze);
  color: var(--obs-bronze);
}
.action-card {
  padding: 14px;
  border-radius: var(--radius-md);
  background: var(--obs-bg);
  border: 1px solid var(--obs-border);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.action-card.highlight {
  border-color: rgba(196, 164, 132, 0.5);
}
.action-card.warn {
  border-color: rgba(245, 158, 11, 0.45);
  background: rgba(245, 158, 11, 0.06);
}
.action-card.success {
  border-color: rgba(74, 222, 128, 0.35);
  background: rgba(74, 222, 128, 0.05);
}
.card-head {
  font-weight: 600;
  font-size: 13px;
}
.card-desc {
  margin: 0;
  color: var(--obs-muted);
  font-size: 12px;
}
.plan-list {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.plan-list dt {
  font-weight: 600;
  font-size: 12px;
  color: var(--obs-bronze);
  margin-top: 4px;
}
.plan-list dd {
  margin: 0;
  font-size: 12px;
  color: var(--obs-muted);
}
.tag-tray {
  padding: 10px 16px;
  border-top: 1px solid var(--obs-border);
  background: var(--obs-bg);
}
.tray-head {
  display: flex;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--obs-muted);
  margin-bottom: 6px;
}
.link-btn {
  background: none;
  border: none;
  color: var(--obs-subtle);
  text-decoration: underline;
  font-size: 11px;
  padding: 0;
}
.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-height: 24px;
}
.tray-empty {
  font-size: 11.5px;
  color: var(--obs-subtle);
}
.tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  background: var(--obs-tag-soft);
  border: 1px solid rgba(148, 60, 49, 0.45);
  color: #FCA5A5;
}
.tag-chip.db {
  background: rgba(59, 130, 246, 0.14);
  border-color: rgba(59, 130, 246, 0.4);
  color: #93C5FD;
}
.tag-chip button {
  background: none;
  border: none;
  color: inherit;
  padding: 0;
  font-weight: 700;
}
.composer {
  padding: 12px 16px;
  border-top: 1px solid var(--obs-border);
  display: flex;
  gap: 8px;
  background: var(--obs-surface);
}
.composer input {
  flex: 1;
  background: var(--obs-bg);
  border: 1px solid var(--obs-border);
  border-radius: var(--radius-sm);
  padding: 9px 12px;
  outline: none;
}
.composer input:focus {
  border-color: var(--obs-bronze);
}
.btn-bronze {
  background: var(--obs-bronze);
  color: #111113;
  border: none;
  border-radius: var(--radius-sm);
  padding: 9px 14px;
  font-weight: 600;
  font-size: 12px;
}
.btn-bronze:hover:not(:disabled) {
  background: var(--obs-bronze-hover);
}
.btn-bronze:disabled {
  opacity: 0.45;
  cursor: default;
}
.btn-bronze.full,
.btn-danger-outline.full {
  width: 100%;
}
.btn-danger-outline {
  background: transparent;
  border: 1px solid rgba(248, 113, 113, 0.45);
  color: var(--obs-danger);
  border-radius: var(--radius-sm);
  padding: 9px 14px;
  font-weight: 500;
  font-size: 12px;
}
</style>
