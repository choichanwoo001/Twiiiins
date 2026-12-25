<template>
  <section class="canvas-pane">
    <!-- Canvas Toolbar -->
    <div class="toolbar">
      <span v-if="isPrototypeView" class="stage-pill">인터랙티브 프로토타입 (샌드박스)</span>
      <div v-else class="group">
        <div class="segmented versions" role="group" aria-label="화면 비교">
          <button v-if="canCompare" :aria-pressed="comparison==='before'" @click="published=false;comparison='before'">변경 전</button>
          <button v-if="canCompare" :aria-pressed="comparison==='both'" @click="published=false;comparison='both'">나란히 비교</button>
          <button :aria-pressed="published" title="현재 공개된 twiiiins.com" @click="comparison='draft'; published = true">
            실시간
          </button>
          <button :aria-pressed="!published && comparison==='draft'" title="로컬 코드와 미리보기 데이터" @click="published = false;comparison='draft'">
            수정 화면
          </button>
        </div>

        <div v-if="!published" class="segmented">
          <button :class="{ active: mode === 'browse' }" @click="mode = 'browse'">탐색 모드</button>
          <button :class="{ active: mode === 'select', selectActive: mode === 'select' }" @click="mode = 'select'">
            요소 선택 모드
          </button>
        </div>

        <span v-if="!published" class="bridge-pill" :class="{ online: bridgeConnected }">
          <span class="b-dot"></span>
          {{ bridgeConnected ? '브릿지 연결됨' : '미리보기 연결 중' }}
        </span>

        <a v-else class="open-site" :href="publishedSrc" target="_blank" rel="noopener noreferrer">
          새 탭에서 열기 ↗
        </a>
      </div>

      <div class="segmented">
        <button :class="{ active: viewport === 'pc' }" @click="viewport = 'pc'">
          PC 1366 <span v-if="viewport === 'pc'" class="scale-tag">{{ Math.round(frameScale * 100) }}%</span>
        </button>
        <button :class="{ active: viewport === 'tablet' }" @click="viewport = 'tablet'">태블릿 768</button>
        <button :class="{ active: viewport === 'mobile' }" @click="viewport = 'mobile'">모바일 390</button>
      </div>
    </div>

    <!-- Luminous White Stage inside Obsidian Backdrop -->
    <div ref="stageEl" class="stage">
      <!-- 1. Sandboxed Prototype iframe (Path 2) -->
      <div v-if="isPrototypeView" class="scaled-box" :style="scaledBoxStyle">
        <iframe
          class="paper-frame"
          :style="scaledIframeStyle"
          sandbox="allow-scripts"
          :srcdoc="activeJob.prototypeHtml"
          title="Twiiiins Interactive Prototype"
        ></iframe>
      </div>

      <div v-else class="preview-wrap">
        <div v-if="!published && !bridgeConnected" class="bridge-tip">
          <template v-if="previewUrl">
            <a :href="draftSrc" target="_blank" rel="noopener noreferrer">새 탭에서 미리보기 인증</a>
            <button @click="refreshDraft">다시 연결</button>
          </template>
          <template v-else>실시간 연결: <code>frontend/</code>에서 <code>VITE_STUDIO_BRIDGE=true VITE_DUMMY_DATA=true npm run dev</code> 실행 시 자동 연결됩니다.</template>
        </div>
        <div class="frames">
          <div v-if="!published && comparison!=='draft'" class="scaled-box" :style="scaledBoxStyle">
            <iframe class="paper-frame" :style="scaledIframeStyle" :src="beforeSrc" title="작업 시작 전 화면" sandbox="allow-scripts allow-same-origin"></iframe>
          </div>
          <div v-show="comparison!=='before' || published" class="scaled-box" :style="scaledBoxStyle">
          <!-- Keep the editable page mounted so comparison preserves scroll, form state and tags. -->
          <iframe
            v-show="!published"
            ref="draftFrame"
            class="paper-frame"
            :style="scaledIframeStyle"
            :src="draftSrc"
            title="Twiiiins 수정 화면"
            @load="syncToDraft"
          ></iframe>
          <iframe
            v-if="published"
            class="paper-frame"
            :style="scaledIframeStyle"
            :src="publishedSrc"
            title="Twiiiins 실시간 사이트"
            referrerpolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin"
          ></iframe>
        </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';

const props = defineProps({
  previewUrl: { type: String, default: '' },
  page: { type: String, default: '/concerts' },
  tags: { type: Array, default: () => [] },
  activeJob: { type: Object, default: null }
});

const emit = defineEmits(['update:page', 'toggle-tag']);
const published = defineModel('published', { type: Boolean, default: false });
const mode = ref('select');
const viewport = ref('pc');
const comparison = ref('draft');
const canCompare = computed(()=>props.activeJob?.beforeReady && props.activeJob?.checkpoints?.length>1 && props.activeJob.status!=='CANCELLED');
const beforeSrc = computed(()=>draftBaseUrl+'/__before'+props.page+'?v='+props.activeJob?.id);
watch(canCompare,can=>{ if(!can) comparison.value='draft'; });
const bridgeConnected = ref(false);
const draftFrame = ref(null);
const stageEl = ref(null);
const stageWidth = ref(960);

const frameDims = computed(() =>
  viewport.value === 'mobile' ? { w: 390, h: 780 } : viewport.value === 'tablet' ? {w:768,h:1024} : { w: 1366, h: 860 }
);

const frameScale = computed(() => {
  const avail = Math.max(120,(stageWidth.value - 60) / (comparison.value==='both'?2:1));
  return Math.min(1, avail / frameDims.value.w);
});

const scaledBoxStyle = computed(() => ({
  width: `${Math.round(frameDims.value.w * frameScale.value)}px`,
  height: `${Math.round(frameDims.value.h * frameScale.value)}px`
}));

const scaledIframeStyle = computed(() => ({
  width: `${frameDims.value.w}px`,
  height: `${frameDims.value.h}px`,
  transform: `scale(${frameScale.value})`,
  transformOrigin: 'top left'
}));

const draftBaseUrl = (props.previewUrl || import.meta.env.VITE_TWIIIINS_PREVIEW_URL || 'http://127.0.0.1:5173').replace(/\/$/, '');
const draftOrigin = new URL(draftBaseUrl, window.location.href).origin;
const publishedSrc = computed(() => 'https://twiiiins.com' + props.page);

const isPrototypeView = computed(
  () => props.activeJob?.status === 'PROTOTYPE_REVIEW' && Boolean(props.activeJob?.prototypeHtml)
);

// Let the site router navigate without reloading the iframe on each route update.
const draftSrc = ref(draftBaseUrl + props.page);
function refreshDraft() {
  bridgeConnected.value = false;
  draftSrc.value = draftBaseUrl + props.page + '?studio=' + Date.now();
}
watch(() => props.activeJob?.updatedAt, () => {
  if (props.previewUrl && ['PREVIEW_READY','CANCELLED'].includes(props.activeJob?.status)) {
    comparison.value='draft';
    refreshDraft();
  }
});
watch(isPrototypeView, (showingPrototype) => {
  bridgeConnected.value = false;
  if (!showingPrototype) draftSrc.value = draftBaseUrl + props.page;
});

watch(() => props.activeJob?.status, (status) => {
  if (status === 'PREVIEW_READY' || status === 'PROTOTYPE_REVIEW') published.value = false;
});

function postToDraft(payload) {
  const win = draftFrame.value?.contentWindow;
  if (!win) return;
  win.postMessage(payload, draftOrigin);
}

function syncToDraft() {
  postToDraft({ type: 'STUDIO_SET_MODE', mode: mode.value });
  postToDraft({ type: 'STUDIO_SYNC_TAGS', tagIds: props.tags.map((t) => t.id) });
}

function onBridgeMessage(event) {
  if (event.origin !== draftOrigin || !draftFrame.value || event.source !== draftFrame.value.contentWindow) return;
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'STUDIO_BRIDGE_READY') {
    bridgeConnected.value = true;
    syncToDraft();
  } else if (!published.value && msg.type === 'STUDIO_ELEMENT_CLICKED' && msg.tag) {
    emit('toggle-tag', msg.tag);
  } else if (msg.type === 'STUDIO_ROUTE_CHANGED' && typeof msg.path === 'string') {
    if (/^\/(?!\/|admin|login|team|dev|newsletter)/i.test(msg.path) && msg.path !== props.page) {
      emit('update:page', msg.path);
    }
  }
}

watch(mode, () => postToDraft({ type: 'STUDIO_SET_MODE', mode: mode.value }));
watch(
  () => props.tags.map((tag) => tag.id),
  (tagIds) => postToDraft({ type: 'STUDIO_SYNC_TAGS', tagIds })
);

let resizeObs = null;

onMounted(() => {
  window.addEventListener('message', onBridgeMessage);
  if (stageEl.value && typeof ResizeObserver !== 'undefined') {
    stageWidth.value = stageEl.value.clientWidth || 960;
    resizeObs = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w) stageWidth.value = w;
    });
    resizeObs.observe(stageEl.value);
  }
});
onBeforeUnmount(() => {
  window.removeEventListener('message', onBridgeMessage);
  resizeObs?.disconnect();
});
</script>

<style scoped>
.frames { display:flex; gap:12px; align-items:flex-start }
.canvas-pane { min-width:0 }
.toolbar { flex-shrink:0 }
.bridge-tip a { color: inherit; }
.bridge-tip button { margin-left: 12px; color: inherit; cursor: pointer; background: transparent; border: 0; }
.canvas-pane {
  display: flex;
  flex-direction: column;
  background: var(--obs-stage);
  min-height: 0;
}
.toolbar {
  min-height: 46px;
  padding: 6px 16px;
  background: var(--obs-bg);
  border-bottom: 1px solid var(--obs-border);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.segmented {
  display: inline-flex;
  background: var(--obs-surface);
  border: 1px solid var(--obs-border);
  border-radius: var(--radius-sm);
  padding: 2px;
}
.segmented button {
  background: transparent;
  border: none;
  color: var(--obs-muted);
  padding: 4px 10px;
  border-radius: 4px;
  font-size: 11.5px;
}
.segmented button.active {
  background: var(--obs-elevated);
  color: var(--obs-text);
  font-weight: 500;
}
.segmented button.selectActive {
  background: var(--obs-tag);
  color: #FFF;
}
.versions button[aria-pressed="true"] {
  color: #17171a;
  background: var(--obs-bronze);
  font-weight: 600;
}
.open-site {
  color: var(--obs-muted);
  font-size: 11.5px;
  text-decoration: none;
}
.open-site:hover {
  color: var(--obs-text);
}
.stage-pill,
.bridge-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--obs-muted);
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--obs-border);
}
.bridge-pill .b-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--obs-subtle);
}
.bridge-pill.online {
  color: var(--obs-success);
  border-color: rgba(74, 222, 128, 0.35);
}
.bridge-pill.online .b-dot {
  background: var(--obs-success);
}
.stage {
  flex: 1;
  overflow: auto;
  padding: 24px;
  display: flex;
  justify-content: center;
  align-items: flex-start;
}
.preview-wrap {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.scale-tag {
  font-size: 10px;
  color: var(--obs-bronze);
  margin-left: 3px;
}
.scaled-box {
  position: relative;
  overflow: hidden;
  border-radius: var(--radius-md);
  border: 1px solid var(--obs-border);
  background: #FFFFFF;
  flex-shrink: 0;
}
.bridge-tip {
  font-size: 11.5px;
  color: var(--obs-muted);
  background: var(--obs-surface);
  border: 1px solid var(--obs-border);
  border-radius: var(--radius-sm);
  padding: 8px 12px;
}
.bridge-tip code {
  color: var(--obs-bronze);
}
.paper-frame {
  display: block;
  border: none;
  background: #FFFFFF;
}
</style>
