<template>
  <LoginView v-if="!user && localLogin && LoginView" @logged-in="onLoggedIn" />
  <main v-else-if="!user" class="access-state">
    <section role="status">
      <div>TWIIIINS STUDIO</div>
      <p>{{ accessMessage || '관리자 인증을 확인하고 있습니다…' }}</p>
      <template v-if="accessMessage">
        <button class="btn-bronze" @click="reload">다시 접속</button>
        <a v-if="accessMode" href="/cdn-cgi/access/logout">다른 계정으로 로그인</a>
      </template>
    </section>
  </main>

  <div v-else class="studio-shell">
    <TopBar
      :user="user"
      :lock="lock"
      :active-job="activeJob"
      @history="showHistory"
      @logout="logout"
      @force-unlock="forceUnlock"
      @new-job="startFreshView"
    />

    <main class="split-view">
      <ChatPanel
        :user="user"
        :edit-provider="editProvider"
        :publish-enabled="publishEnabled"
        :ai-disabled="aiDisabled"
        :active-job="activeJob"
        :tags="tags"
        :busy="busy"
        :published="published"
        @show-draft="published = false"
        @submit-text="onSubmitText"
        @remove-tag="removeTag"
        @clear-tags="tags = []"
        @advance-prototype="onAdvancePrototype"
        @advance-plan="onAdvancePlan"
        @action="jobAction"
        @approve-plan="onApprovePlan"
        @approve-preview="onApprovePreview"
        @dev-approve="onDevApprove"
        @rollback="onRollback"
        @escalate="onEscalate"
        @cancel="onCancel"
      />
      <PreviewCanvas :key="previewUrl"
        :preview-url="previewUrl"
        v-model:page="targetPage"
        v-model:published="published"
        :tags="tags"
        :active-job="activeJob"
        @toggle-tag="toggleTag"
      />
    </main>

    <dialog ref="historyDialog" class="history">
      <header><strong>작업 이력</strong><button @click="historyDialog.close()">닫기</button></header>
      <p v-if="!history.length">아직 저장된 작업이 없습니다.</p>
      <details v-for="item in history" :key="item.id">
        <summary>{{ item.messages[0]?.text }}<small>{{ new Date(item.createdAt).toLocaleString('ko-KR') }} · {{ historyLabel(item) }}</small></summary>
        <p v-for="msg in item.messages" :key="msg.id">{{ msg.sender==='user'?'요청':'답변' }} · {{ msg.text }}</p>
        <p v-for="(v,i) in item.checkpoints" :key="v.sha">V{{i}} · {{v.title}}</p>
      </details>
    </dialog>
    <div v-if="notice" class="toast">{{ notice }}</div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, defineAsyncComponent } from 'vue';
import { studioApi } from './api.js';
import TopBar from './components/TopBar.vue';
import ChatPanel from './components/ChatPanel.vue';
import PreviewCanvas from './components/PreviewCanvas.vue';

const LoginView = import.meta.env.MODE === 'access' ? null : defineAsyncComponent(() => import('./components/LoginView.vue'));
const user = ref(null);
const localLogin = ref(false);
const accessMode = ref(false);
const accessMessage = ref('');
const aiDisabled = ref(false);
const previewUrl = ref('');
let expiryTimer;
const reload = () => window.location.reload();
function restorePage(event) {
  if (event.persisted && (accessMode.value || import.meta.env.MODE === "admin")) reload();
}

function resetSession() {
  clearTimeout(expiryTimer);
  history.value = [];
  user.value = null;
  activeJob.value = null;
  lock.value = { locked: false, lock: null, job: null };
  tags.value = [];
  published.value = false;
  editProvider.value = '';
  previewUrl.value = '';
  publishEnabled.value = false;
}

function authFailed({ detail }) {
  resetSession();
  localLogin.value = detail?.data?.error === 'UNAUTHORIZED' && !!LoginView;
  if (detail?.data?.error?.startsWith('ACCESS_') || detail?.data?.error === 'ADMIN_ONLY') accessMode.value = true;
  accessMessage.value = detail?.message || '로그인이 만료되었습니다. 다시 접속해 주세요.';
}
const lock = ref({ locked: false, lock: null, job: null });
const activeJob = ref(null);
const targetPage = ref('/concerts');
const published = ref(false);
const tags = ref([]);
const busy = ref(false);
const notice = ref('');
const editProvider = ref('');
const publishEnabled = ref(false);
const historyDialog = ref(null);
const history = ref([]);
async function showHistory() {
  try {
    history.value=(await studioApi.listJobs()).jobs;
    historyDialog.value.showModal();
  } catch(err) {flash(err.message);}
}
function historyLabel(job) {
  return ({PR_PENDING:'GitHub 검토',LOCAL_APPROVED:'로컬 승인',CANCELLED:'취소',PAUSED:'중단',REVIEW_REQUIRED:'개발자 검토',PREVIEW_READY:'미리보기',PLAN_REVIEW:'계획 확인',DEPLOYED:'배포',ESCALATED:'문의',EXPIRED:'만료'})[job.status] || '진행 중';
}
let timer;
let polling=false;
async function poll() {
  const current = activeJob.value;
  if (!user.value || !current?.workflow || !lock.value.locked || polling || busy.value) return;
  polling=true;
  try {
    const res = await studioApi.job(current.id);
    if (activeJob.value!==current || busy.value) return;
    if (res.job.updatedAt!==current.updatedAt || res.job.status!==current.status) {
      activeJob.value = res.job;
      if (['CANCELLED','LOCAL_APPROVED'].includes(res.job.status)) await refreshJobs();
    }
  } catch(err) { if(user.value) flash(err.message); }
  finally {polling=false;}
}
async function jobAction(body) {
  if (busy.value) return;
  busy.value=true;
  try {
    const res = await studioApi.sendMessage(activeJob.value.id,body);
    activeJob.value=res.job;
    lock.value=res.lock;
    published.value=false;
  } catch(err) { flash(err.message); }
  finally { busy.value=false; }
}

function flash(msg) {
  notice.value = msg;
  setTimeout(() => {
    if (notice.value === msg) notice.value = '';
  }, 3500);
}

async function hydrate() {
  try {
    const me = await studioApi.me();
    accessMode.value = me.mode === 'cloudflare';
    localLogin.value = me.mode !== 'cloudflare';
    if (me.mode === 'admin') {
      const response = await fetch(me.previewUrl+'/__session',{
        method:'POST',credentials:'include',redirect:'error',body:me.previewTicket
      }).catch(()=>null);
      if (!response?.ok) throw Error('미리보기 인증에 실패했습니다. 두 주소의 연결을 확인한 후 다시 접속해 주세요.');
    }
    previewUrl.value = me.previewUrl || '';
    if (me.expiresAt) {
      clearTimeout(expiryTimer);
      expiryTimer = setTimeout(() => authFailed({detail:{data:{error:"UNAUTHORIZED"}}}), Math.max(0, me.expiresAt - Date.now()));
    }
    user.value = me.user;
    await refreshJobs();
  } catch (err) {
    authFailed({ detail: err });
  }
}

async function refreshJobs() {
  const res = await studioApi.listJobs();
  if(res.previewUrl) previewUrl.value=res.previewUrl;
  editProvider.value = res.editProvider || '';
  aiDisabled.value = !!res.aiDisabled;
  publishEnabled.value = !!res.publishEnabled;
  lock.value = res.lock;
  if (res.lock?.job) {
    activeJob.value = res.lock.job;
    if (activeJob.value.workflow) targetPage.value=activeJob.value.targetPage;
    tags.value = [...(res.lock.job.tags || [])];
  }
}

async function onLoggedIn() {
  await hydrate();
}

async function logout() {
  if (accessMode.value) {
    resetSession();
    window.location.assign('/cdn-cgi/access/logout');
    return;
  }
  await studioApi.logout();
  resetSession();
  localLogin.value = true;
}

function startFreshView() {
  published.value = false;
  activeJob.value = null;
  tags.value = [];
}

function toggleTag(tag) {
  const idx = tags.value.findIndex((t) => t.id === tag.id);
  if (idx >= 0) {
    tags.value.splice(idx, 1);
  } else {
    tags.value.push(tag);
  }
}

function removeTag(id) {
  tags.value = tags.value.filter((t) => t.id !== id);
}

async function onSubmitText(text, onSuccess) {
  published.value = false;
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
    onSuccess();
  } catch (err) {
    if (err.data?.error==='EDIT_LOCK_ACTIVE') await refreshJobs();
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
  try {
    const res = await studioApi.sendMessage(activeJob.value.id, { action: 'advance_plan' });
    activeJob.value = res.job;
  } catch (err) {
    flash(err.message);
  }
}

async function onApprovePlan() {
  const res = await studioApi.sendMessage(activeJob.value.id, { action: 'approve_plan' });
  activeJob.value = res.job;
}

async function onApprovePreview() {
  if (busy.value) return;
  busy.value=true;
  let res;
  try {
    res = await studioApi.approvePreview(activeJob.value.id,{sha:activeJob.value.checkpoints?.at(-1)?.sha,publicPR:publishEnabled.value});
  }
  catch(err){flash(err.message);return;}
  finally {busy.value=false;}
  activeJob.value = res.job;
  lock.value = res.lock;
  if (res.job.release) return;
  if (res.job.status === 'LOCAL_APPROVED') return flash('로컬 수정이 승인되었습니다. 운영 배포는 꺼져 있습니다.');
  flash(res.job.status === 'DEPLOYED' ? '운영 사이트에 반영되었어요!' : '개발자 승인을 기다리고 있어요.');
}

async function onDevApprove() {
  const res = await studioApi.devApprove(activeJob.value.id);
  activeJob.value = res.job;
  lock.value = res.lock;
  flash(res.job.status === 'LOCAL_APPROVED' ? '로컬 수정이 승인되었습니다.' : '개발자 승인 완료 후 운영 배포를 실행했습니다.');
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
  if (activeJob.value.workflow) {
    if (window.confirm('이 작업 전체를 취소하고 시작 버전으로 되돌릴까요?')) await jobAction({action:'cancel'});
    return;
  }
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

onMounted(() => {
  window.addEventListener('studio-auth-error', authFailed);
  window.addEventListener('pageshow', restorePage);
  timer=setInterval(poll,1200);
  hydrate();
});
onBeforeUnmount(() => {
  clearInterval(timer);
  window.removeEventListener('studio-auth-error', authFailed);
  window.removeEventListener('pageshow', restorePage);
  clearTimeout(expiryTimer);
});
</script>

<style scoped>
.history { background:var(--obs-surface); border:1px solid var(--obs-border-strong); color:var(--obs-text); width:min(90vw,520px); max-height:75vh; border-radius:14px; padding:20px; overflow-wrap:anywhere }
.history::backdrop { background:#0009 }
.history header { display:flex; justify-content:space-between; align-items:center; margin-bottom:12px }
.history button { padding:6px 12px; background:var(--obs-elevated); border:1px solid var(--obs-border-strong); border-radius:6px }
.history details { border-top:1px solid var(--obs-border); padding:12px 0 }
.history summary { cursor:pointer }
.history small { display:block; color:var(--obs-bronze); padding-top:5px }
.history p { font-size:12px; color:var(--obs-muted) }
.access-state { height: 100%; display: grid; place-items: center; background: var(--obs-stage); }
.access-state section { padding: 32px; max-width: 430px; color: var(--obs-text); }
.access-state section div { letter-spacing: .2em; }
.access-state p { line-height: 1.65; color: var(--obs-muted); margin: 16px 0 24px; }
.access-state a { margin-left: 18px; color: var(--obs-bronze); font-size: 13px; }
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
