<template>
  <aside class="chat-pane">
    <div class="modes" role="group" aria-label="대화 모드">
      <button :aria-pressed="!chatting" @click="chatting = false">사이트 수정</button>
      <button v-if="editProvider === 'codex'" :aria-pressed="chatting" @click="chatting = true">AI 채팅</button>
      <button v-if="chatting && turns.length" class="link-btn" :disabled="waiting" @click="clearChat">
        대화 지우기
      </button>
    </div>
    <!-- Thread Header -->
    <div v-if="!chatting && activeJob" class="pane-header">
      <div>
        <div class="pane-title">{{ jobTitle }}</div>
        <div class="pane-sub">
          상태: {{ statusLabel(activeJob.status) }}
          <span v-if="activeJob.pathType === 'PATH_2_FEATURE' && activeJob.status === 'CLARIFYING'">
            · 구체화 {{ activeJob.clarifyTurns }}/5회
          </span>
          <span v-if="activeJob.pathType === 'PATH_2_FEATURE' && activeJob.status === 'PROTOTYPE_REVIEW'">
            · 프로토타입 {{ activeJob.prototypeTurns }}/5회
          </span>
        </div>
      </div>

      <div v-if="!isTerminal" class="header-actions">
        <button v-if="!activeJob.workflow" class="btn-subtle" @click="$emit('escalate')">
          개발자 문의
        </button>
        <button v-if="!running && (!activeJob.release?.number || activeJob.release.stage==='CLOSED')" :disabled="busy" class="btn-subtle" @click="$emit('cancel')">
          취소
        </button>
      </div>
    </div>

    <!-- Developer-only technical strip -->
    <div v-if="!chatting && user.role === 'DEVELOPER' && activeJob?.technicalSpec" class="dev-strip">
      <strong>DEV</strong>
      <span>{{ activeJob.technicalSpec }}</span>
    </div>

    <!-- Message & Workflow Stream -->
    <div ref="stream" class="stream">
      <template v-if="chatting">
        <template v-for="(turn, i) in turns" :key="i">
          <div class="msg-row user"><div class="bubble">{{ turn.question }}</div></div>
          <div class="msg-row ai"><div class="bubble">{{ turn.answer }}</div></div>
        </template>
        <template v-if="waiting">
          <div class="msg-row user"><div class="bubble">{{ question }}</div></div>
          <div class="pane-sub" role="status">답변을 기다리고 있어요…</div>
        </template>
      </template>
      <template v-else-if="activeJob">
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

        <JobSteps v-if="activeJob.workflow" :job="activeJob" :publish-enabled="publishEnabled" :busy="busy" :terminal="isTerminal" :running="running" :published="published"
          @action="$emit('action',$event)" @approve-preview="$emit('approve-preview')" @show-draft="$emit('show-draft')" />
        <template v-else>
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
          <p v-if="editProvider === 'codex'" class="card-desc">신규 기능은 계획까지만 지원합니다. 화면 수정은 새 작업에서 요소를 선택해 주세요.</p>
          <button v-else class="btn-bronze full" @click="$emit('approve-plan')">
            계획 승인하고 구현 시작하기
          </button>
        </div>

        <!-- Preview Ready Card -->
        <div v-if="activeJob.status === 'PREVIEW_READY' && editProvider === 'codex' && !activeJob.changedFiles?.length" class="action-card">
          <p class="card-desc">아직 적용된 변경이 없습니다. 화면 코드를 수정하려면 새 작업에서 화면 요소를 선택해 주세요.</p>
        </div>
        <div v-else-if="activeJob.status === 'PREVIEW_READY'" class="action-card highlight">
          <div class="card-head">프리뷰 최종 승인</div>
          <p class="card-desc">승인 전에 수정 화면을 PC와 모바일에서 확인해 주세요.</p>
          <button v-if="published" class="btn-bronze full" @click="$emit('show-draft')">
            수정 화면 보기
          </button>
          <button v-else class="btn-bronze full" :disabled="busy" @click="$emit('approve-preview')">
            {{ publishEnabled ? '프리뷰 승인하고 바로 운영 배포' : '로컬 수정 승인하고 작업 마치기' }}
          </button>
        </div>

        <!-- Waiting Developer Approval (Destructive Guardrail) -->
        <div v-if="activeJob.status === 'WAITING_DEV_APPROVAL'" class="action-card warn">
          <div class="card-head">개발자 승인 대기 중</div>
          <p class="card-desc">
            파괴적 작업(스키마·보안·배포·대량 변경 또는 AI 위험 감지)으로 분류되어 자동 배포가 보류되었습니다.
          </p>
          <button v-if="published" class="btn-bronze full" @click="$emit('show-draft')">
            수정 화면 보기
          </button>
          <button v-else-if="user.role === 'DEVELOPER'" class="btn-bronze full" @click="$emit('dev-approve')">
            {{ publishEnabled ? '개발자 권한으로 diff 확인 및 배포 승인' : '개발자 권한으로 로컬 수정 승인' }}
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
      </template>
      <section v-else-if="editProvider==='codex'" class="welcome">
        <h3>어떤 부분을 바꿔 볼까요?</h3>
        <p>오른쪽에서 요소를 선택하거나 현재 페이지의 수정 사항을 입력하세요. 계획을 확인한 뒤 수정을 시작합니다.</p>
        <button v-for="example in examples" :key="example" class="quick-chip" @click="draft=example">{{ example }}</button>
      </section>
    </div>

    <div v-if="tags.length" class="tag-tray">
      <div class="tray-head">
        <span aria-live="polite">선택한 요소 {{ tags.length }}개</span>
        <button class="link-btn" @click="$emit('clear-tags')">모두 지우기</button>
      </div>
      <div class="tag-list">
        <span v-for="t in tags" :key="t.id" class="tag-chip" :class="{ db: t.isDbBound }">
          <span class="tag-label" :title="t.label">{{ t.label }}</span>
          <button :aria-label="t.label + ' 선택 해제'" @click="$emit('remove-tag', t.id)">×</button>
        </span>
      </div>
    </div>

    <!-- Chat Input -->
    <div v-if="aiDisabled" class="chat-note">서버 AI 연결 전입니다. 미리보기만 사용할 수 있습니다.</div>
    <div v-else-if="!editProvider" class="chat-error" role="alert">새 기능을 사용하려면 Studio 서버를 다시 시작해 주세요.</div>
    <div v-else-if="!chatting && editProvider === 'codex'" class="chat-note">
      Codex CLI · 요청과 관련 공개 화면 코드를 OpenAI로 보냅니다.
    </div>
    <template v-if="chatting">
      <div v-if="chatError" class="chat-error" role="alert">{{ chatError }}</div>
      <div v-if="editProvider === 'codex'" class="chat-note">Codex CLI · 대화와 선택한 요소 이름을 OpenAI로 보냅니다. 사이트는 변경되지 않습니다.</div>
      <form class="composer" @submit.prevent="ask">
        <input v-model="question" maxlength="4000" placeholder="AI에게 질문해 보세요" :disabled="waiting" />
        <button class="btn-bronze" :disabled="!editProvider || waiting || !question.trim()">전송</button>
      </form>
    </template>
    <form v-else class="composer" @submit.prevent="submit">
      <input
        v-model="draft"
        maxlength="4000"
        type="text"
        :placeholder="activeJob && !isTerminal ? '추가 수정 사항을 말씀해 주세요...' : '바꾸고 싶은 내용을 편하게 말씀해 주세요...'"
        :disabled="!editProvider || busy || running || (activeJob && (isTerminal || activeJob.release))"
      />
      <button type="submit" class="btn-bronze" :disabled="!editProvider || busy || running || !draft.trim() || (activeJob && (isTerminal || activeJob.release))">
        {{ busy ? '처리 중…' : '전송' }}
      </button>
    </form>
  </aside>
</template>

<script setup>
import JobSteps from './JobSteps.vue';
import { ref, computed, nextTick, watch } from 'vue';
import { studioApi } from '../api.js';

const props = defineProps({
  user: { type: Object, required: true },
  editProvider: { type: String, default: '' },
  publishEnabled: { type: Boolean, default: false },
  aiDisabled: { type: Boolean, default: false },
  activeJob: { type: Object, default: null },
  published: { type: Boolean, default: false },
  tags: { type: Array, default: () => [] },
  busy: { type: Boolean, default: false }
});

const emit = defineEmits([
  'action',
  'show-draft',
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
const chatting = ref(false);
const question = ref('');
const turns = ref([]);
const waiting = ref(false);
const chatError = ref('');
const stream = ref(null);

function clearChat() {
  turns.value = [];
  chatError.value = '';
}

function scrollChat() {
  nextTick(() => {
    if (stream.value) stream.value.scrollTop = stream.value.scrollHeight;
  });
}

async function ask() {
  const text = question.value.trim();
  if (!props.editProvider || !text || waiting.value) return;
  waiting.value = true;
  chatError.value = '';
  scrollChat();
  try {
    const { reply } = await studioApi.chat({
      text,
      history: turns.value.slice(-6),
      labels: props.tags.map(tag => tag.label)
    });
    turns.value.push({ question: text, answer: reply });
    question.value = '';
  } catch (err) {
    chatError.value = err.message;
  } finally {
    waiting.value = false;
    scrollChat();
  }
}

const examples = ['제목을 조금 더 크게 만들어 줘','모바일에서 카드 사이 간격을 줄여 줘','공연 이름과 장소를 검색할 수 있게 해 줘'];
const running = computed(()=>['PLANNING','IMPLEMENTING_AND_TESTING','RESTORING'].includes(props.activeJob?.status));
watch([()=>props.activeJob?.status,()=>props.activeJob?.messages?.length],()=>{ if(!chatting.value) scrollChat(); });
const TERMINAL = new Set(['LOCAL_APPROVED', 'DEPLOYED', 'ROLLED_BACK', 'CANCELLED', 'EXPIRED', 'ESCALATED']);
const isTerminal = computed(() => props.activeJob && TERMINAL.has(props.activeJob.status));

const jobTitle = computed(() => {
  if (!props.activeJob) return '';
  if (props.activeJob.workflow) return ({design:'디자인 변경',simple:'화면 수정',feature:'기능 추가',fix:'오류 수정',review:'요청 검토'})[props.activeJob.routing.type];
  const map = {
    PATH_0_CONTENT: '콘텐츠 즉시 수정 (경로 0)',
    PATH_1_UI: 'UI/UX 수정 (경로 1)',
    PATH_2_FEATURE: '신규 기능·화면 추가 (경로 2)'
  };
  return map[props.activeJob.pathType] || '수정 작업';
});

function statusLabel(status) {
  const labels = {
    PLANNING:'계획 작성 중', IMPLEMENTING_AND_TESTING:'수정 및 검증 중', RESTORING:'복원 중', PAUSED:'일시 중단', REVIEW_REQUIRED:'개발자 검토 필요',
    LOCKED_RECEIVED: '접수됨',
    CLARIFYING: '요청 구체화 중',
    PROTOTYPE_REVIEW: '프로토타입 확인',
    PLAN_REVIEW: '수정 계획서 승인 대기',
    PREVIEW_READY: '프리뷰 승인 대기',
    WAITING_DEV_APPROVAL: '개발자 승인 대기',
    PR_PENDING: 'GitHub 검토 및 배포 확인',
    LOCAL_APPROVED: '로컬 수정 승인 완료',
    DEPLOYED: '운영 반영 완료',
    ROLLED_BACK: '롤백 완료',
    ESCALATED: '개발자 문의 전달됨',
    CANCELLED: '취소됨',
    EXPIRED: '24시간 만료됨'
  };
  return labels[status] || status;
}

function submit() {
  const text = draft.value.trim();
  if (!props.editProvider || !text || props.busy) return;
  emit('submit-text', text, () => { draft.value = ''; });
}
</script>

<style scoped>
.welcome { display:grid; gap:10px; padding:12px 0; line-height:1.7 }
.welcome p { margin:0 0 8px; color:var(--obs-muted) }
.welcome h3 { margin:0; font-size:16px }
.chat-pane {
  display: flex;
  flex-direction: column;
  background: var(--obs-surface);
  border-right: 1px solid var(--obs-border);
  min-height: 0;
  min-width: 0;
}
.modes {
  display: flex;
  gap: 4px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--obs-border);
}
.modes button[aria-pressed] {
  padding: 6px 10px;
  background: transparent;
  border: 0;
  border-radius: var(--radius-sm);
  font-size: 12px;
  color: var(--obs-muted);
}
.modes button[aria-pressed="true"] {
  background: var(--obs-bronze-soft);
  color: var(--obs-bronze);
  font-weight: 600;
}
.modes .link-btn {
  margin-left: auto;
}
.chat-note, .chat-error {
  font-size: 11.5px;
  padding: 8px 16px;
  color: var(--obs-muted);
}
.chat-error {
  color: var(--obs-danger);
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
.msg-row {
  display: flex;
}
.msg-row.user {
  justify-content: flex-end;
}
.bubble {
  max-width: 88%;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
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
  max-height: min(20vh, 144px);
  overflow-y: auto;
}
.tag-label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tag-chip {
  display: inline-flex;
  max-width: 100%;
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
  min-width: 0;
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
