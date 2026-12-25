<template>
  <section class="workflow" aria-label="작업 진행 상황">
    <div v-if="running" role="status" class="progress">
      <span class="spinner"></span>
      <span>{{ job.events.at(-1)?.detail || '작업 준비 중' }}</span>
      <button :disabled="busy" @click="act('pause')">중단</button>
    </div>
    <div v-if="job.problem" role="alert" class="warning">{{ job.problem }}</div>
    <ul v-if="job.reviewChecks"><li v-for="item in job.reviewChecks" :key="item">{{ item }}</li></ul>
    <template v-if="job.status === 'PLAN_REVIEW'">
      <div class="kicker">수정 계획 · 최대 {{ job.routing.minutes }}분</div>
      <h3>{{ job.plan.summary }}</h3>
      <ol><li v-for="step in job.plan.steps" :key="step">{{ step }}</li></ol>
      <strong>유지할 내용</strong>
      <ul><li v-for="item in job.plan.preserve" :key="item">{{ item }}</li></ul>
      <strong>완료 조건</strong>
      <ul><li v-for="goal in job.plan.criteria" :key="goal">{{ goal }}</li></ul>
      <details>
        <summary>수정 범위와 검사 방법</summary>
        <p v-for="file in job.plan.files" :key="file">{{ file }}</p>
        <p>브라우저 동작 검사 {{ job.plan.checks.length }}건 · 재시도 최대 {{ job.routing.retries }}회</p>
      </details>
      <button class="primary" :disabled="busy" @click="act('approve_plan',{planId:job.plan.id})">계획 승인하고 수정 시작</button>
      <small>계획을 바꾸려면 아래에 추가 요청을 입력하세요.</small>
    </template>
    <div v-else-if="job.status === 'PAUSED'" class="buttons">
      <button class="primary" :disabled="busy" @click="act('resume')">이어서 진행</button>
      <button :disabled="busy" @click="act('replan')">새 세션으로 계획 작성</button>
    </div>
    <template v-if="job.status === 'PREVIEW_READY'">
      <div class="kicker">미리보기 · V{{ job.checkpoints.length-1 }}</div>
      <h3>변경한 화면을 확인해 주세요</h3>
      <div v-for="goal in job.plan?.criteria" :key="goal" class="checked">{{ goal }}</div>
      <div v-for="check in job.validations.at(-1)?.checks" :key="check" class="checked">{{ check }}</div>
      <button v-if="published" class="primary" @click="$emit('show-draft')">수정 화면 보기</button>
      <button v-else-if="job.changedFiles.length" :disabled="busy" class="primary" @click="$emit('approve-preview')">{{ publishEnabled ? '승인하고 공개 GitHub PR 만들기' : '로컬 수정 승인하고 마치기' }}</button>
      <template v-if="publishEnabled">
        <small>다음 파일의 최종 코드가 공개됩니다. 검토 후 GitHub에서 병합하면 운영 배포가 시작됩니다.</small>
        <p v-for="file in job.changedFiles" :key="file">{{ file }}</p>
      </template>
      <small v-else>운영 사이트에는 반영되지 않습니다. 추가 수정은 아래에 입력하세요.</small>
    </template>
    <template v-if="job.release">
      <strong>{{ stages[job.release.stage] || '검토 요청 확인 필요' }}</strong>
      <a v-if="job.release.url" :href="job.release.url" target="_blank" rel="noopener noreferrer">GitHub에서 PR #{{ job.release.number }} 열기 ↗</a>
      <button v-if="!terminal && job.release.number" :disabled="busy" @click="act('release_status')">검토 및 배포 상태 확인</button>
      <button v-else-if="!terminal" :disabled="busy" @click="act('retry_pr',{sha:job.release.sha})">동일한 승인본으로 공개 PR 다시 요청</button>
    </template>
    <div v-if="job.status==='LOCAL_APPROVED'" class="checked">로컬에 저장했습니다. 운영 배포는 꺼져 있습니다.</div>
    <details v-if="job.checkpoints.length>1" :open="job.status==='PREVIEW_READY'">
      <summary>저장된 버전 {{ job.checkpoints.length }}개</summary>
      <div v-for="(cp,index) in job.checkpoints" :key="cp.sha" class="version">
        <span>V{{ index }} · {{ cp.title }}</span>
        <small v-if="index===job.checkpoints.length-1">현재</small>
        <button v-else-if="!running && !terminal && !job.release" :disabled="busy" @click="restore(index)">복원</button>
      </div>
    </details>
    <details>
      <summary>작업 기록 {{ job.events.length }}건</summary>
      <div v-for="(event,i) in job.events" :key="i" class="log">
        <time>{{ new Date(event.at).toLocaleTimeString('ko-KR',{hour12:false}) }}</time>
        <span>{{ event.detail }}</span>
      </div>
      <p>선택한 스킬 · {{ (job.skills || job.plan?.skills || job.routing.skills).join(', ') }}</p>
      <small>입력 {{ job.usage.input }} · 출력 {{ job.usage.output }} 토큰</small>
    </details>
  </section>
</template>

<script setup>
defineProps({ publishEnabled:Boolean, job:Object, running:Boolean, terminal:Boolean, busy:Boolean, published:Boolean });
const stages = {
  CI:'GitHub 자동 검사 중', CI_FAILED:'자동 검사 실패 · 개발자 확인 필요', REVIEW:'자동 검사 통과 · 검토 및 병합 대기',
  STALE:'운영 버전이 바뀌었습니다. 검토 요청을 닫고 다시 검증해 주세요.', CLOSED:'병합 없이 종료 · 취소하면 시작 버전으로 복구합니다.',
  DEPLOYING:'병합 완료 · 배포 확인 중', DEPLOY_FAILED:'운영 배포 실패 · 개발자 확인 필요', DEPLOYED:'운영 배포와 모니터링 완료'
};
const emit = defineEmits(['action','approve-preview','show-draft']);
const act = (action,options={}) => emit('action',{action,...options});
function restore(version) {
  if (window.confirm('V'+version+' 내용으로 복원하고 다시 검사할까요? 기존 버전은 남습니다.')) act('restore',{version});
}
</script>

<style scoped>
.workflow { display:grid; gap:10px; padding:15px; background:var(--obs-bg); border:1px solid #635040; border-radius:12px; line-height:1.6; font-size:12px; overflow-wrap:anywhere }
h3, p, ol, ul { margin:0 }
h3 { font-size:15px; line-height:1.5 }
ol,ul { padding-left:20px; color:#d3d3da }
li + li { margin-top:5px }
.kicker,strong,summary,a { color:var(--obs-bronze) }
small,details p,time { font-size:11px; color:var(--obs-muted) }
details { border-top:1px solid var(--obs-border); padding-top:9px }
summary { cursor:pointer }
details[open] summary { margin-bottom:8px }
.checked::before { content:'✓'; color:var(--obs-success); margin-right:8px }
button { background:var(--obs-elevated); border:1px solid var(--obs-border-strong); color:var(--obs-text); border-radius:6px; padding:6px 10px; flex-shrink:0 }
button:disabled { opacity:.5 }
.primary { background:var(--obs-bronze); color:var(--obs-bg); padding:10px; font-weight:650 }
.primary:hover { background:var(--obs-bronze-hover) }
.buttons,.progress,.version,.log { display:flex; align-items:center; gap:8px; padding:4px 0 }
.version,.progress { justify-content:space-between }
.version span,.progress span:nth-child(2) { flex:1 }
.warning { color:var(--obs-warning); white-space:pre-wrap }
.spinner { border:2px solid var(--obs-border-strong); border-top-color:var(--obs-bronze); width:14px; height:14px; border-radius:50%; animation:spin 1s linear infinite }
@keyframes spin { to { transform:rotate(360deg) } }
</style>
