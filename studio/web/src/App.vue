<template>
  <LoginView v-if="!user" @logged-in="onLoggedIn" />

  <div v-else class="studio-shell">
    <TopBar
      :user="user"
      :lock="lock"
      :active-job="activeJob"
      @logout="logout"
      @force-unlock="forceUnlock"
      @new-job="startFreshView"
    />

    <main class="split-view">
      <ChatPanel
        :user="user"
        :active-job="activeJob"
        :tags="tags"
        :busy="busy"
        @submit-text="onSubmitText"
        @remove-tag="removeTag"
        @clear-tags="tags = []"
        @advance-prototype="onAdvancePrototype"
        @advance-plan="onAdvancePlan"
        @approve-plan="onApprovePlan"
        @approve-preview="onApprovePreview"
        @dev-approve="onDevApprove"
        @rollback="onRollback"
        @escalate="onEscalate"
        @cancel="onCancel"
      />
      <PreviewCanvas
        v-model:page="targetPage"
        :tags="tags"
        :active-job="activeJob"
        @toggle-tag="toggleTag"
      />
    </main>

    <div v-if="notice" class="toast">{{ notice }}</div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { studioApi } from './api.js';
import LoginView from './components/LoginView.vue';
import TopBar from './components/TopBar.vue';
import ChatPanel from './components/ChatPanel.vue';
import PreviewCanvas from './components/PreviewCanvas.vue';

const user = ref(null);
const lock = ref({ locked: false, lock: null, job: null });
const activeJob = ref(null);
const targetPage = ref('/concerts');
const tags = ref([]);
const busy = ref(false);
const notice = ref('');

function flash(msg) {
  notice.value = msg;
  setTimeout(() => {
    if (notice.value === msg) notice.value = '';
  }, 3500);
}

async function hydrate() {
  try {
    const me = await studioApi.me();
    user.value = me.user;
    await refreshJobs();
  } catch {
    user.value = null;
  }
}

async function refreshJobs() {
  const res = await studioApi.listJobs();
  lock.value = res.lock;
  if (res.lock?.job) {
    activeJob.value = res.lock.job;
  }
}

async function onLoggedIn(u) {
  user.value = u;
  await refreshJobs();
}

async function logout() {
  await studioApi.logout();
  user.value = null;
  activeJob.value = null;
}

function startFreshView() {
  activeJob.value = null;
  tags.value = [];
}

function toggleTag(tag) {
  const idx = tags.value.findIndex((t) => t.id === tag.id);
  if (idx >= 0) {
    tags.value.splice(idx, 1);
  } else {
    if (tags.value.length >= 5) {
      flash('요소 태그는 최대 5개까지 선택할 수 있어요.');
      return;
    }
    tags.value.push(tag);
  }
}

function removeTag(id) {
  tags.value = tags.value.filter((t) => t.id !== id);
}

async function onSubmitText(text) {
  busy.value = true;
  try {
    if (!activeJob.value) {
      const res = await studioApi.createJob({
        prompt: text,
        tags: tags.value,
        targetPage: targetPage.value
      });
      activeJob.value = res.job;
      lock.value = res.lock;
    } else {
      const res = await studioApi.sendMessage(activeJob.value.id, {
        text,
        tags: tags.value
      });
      activeJob.value = res.job;
      if (res.lock) lock.value = res.lock;
    }
  } catch (err) {
    flash(err.message);
  } finally {
    busy.value = false;
  }
}

async function onAdvancePrototype(choiceText) {
  const res = await studioApi.sendMessage(activeJob.value.id, {
    action: 'advance_prototype',
    text: choiceText
  });
  activeJob.value = res.job;
}

async function onAdvancePlan() {
  const res = await studioApi.sendMessage(activeJob.value.id, { action: 'advance_plan' });
  activeJob.value = res.job;
}

async function onApprovePlan() {
  const res = await studioApi.sendMessage(activeJob.value.id, { action: 'approve_plan' });
  activeJob.value = res.job;
}

async function onApprovePreview() {
  const res = await studioApi.approvePreview(activeJob.value.id);
  activeJob.value = res.job;
  lock.value = res.lock;
  flash(res.job.status === 'DEPLOYED' ? '운영 사이트에 반영되었어요!' : '개발자 승인을 기다리고 있어요.');
}

async function onDevApprove() {
  const res = await studioApi.devApprove(activeJob.value.id);
  activeJob.value = res.job;
  lock.value = res.lock;
  flash('개발자 승인 완료 후 운영 배포를 실행했습니다.');
}

async function onRollback() {
  const res = await studioApi.rollback(activeJob.value.id);
  activeJob.value = res.job;
  lock.value = res.lock;
  flash('이전 정상 버전으로 롤백되었습니다.');
}

async function onEscalate() {
  const res = await studioApi.escalate(activeJob.value.id, '편집자 수동 개발자 문의');
  activeJob.value = res.job;
  lock.value = res.lock;
  flash('개발자에게 문의가 전달되었고 작업 잠금이 해제되었습니다.');
}

async function onCancel() {
  const res = await studioApi.cancel(activeJob.value.id);
  activeJob.value = res.job;
  lock.value = res.lock;
  flash('진행 중인 작업이 취소되었습니다.');
}

async function forceUnlock() {
  await studioApi.forceUnlock('개발자 UI 강제 잠금 해제');
  await refreshJobs();
  flash('작업 잠금이 강제 해제되었습니다.');
}

onMounted(hydrate);
</script>

<style scoped>
.studio-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
}
.split-view {
  flex: 1;
  display: grid;
  grid-template-columns: 400px 1fr;
  min-height: 0;
}
@media (max-width: 960px) {
  .split-view {
    grid-template-columns: 1fr;
    grid-template-rows: 1fr 1fr;
  }
}
.toast {
  position: fixed;
  right: 20px;
  bottom: 20px;
  background: var(--obs-elevated);
  border: 1px solid var(--obs-bronze);
  color: var(--obs-text);
  padding: 10px 14px;
  border-radius: var(--radius-md);
  font-size: 12px;
  z-index: 100;
}
</style>
