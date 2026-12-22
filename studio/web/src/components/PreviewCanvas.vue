<template>
  <section class="canvas-pane">
    <!-- Canvas Toolbar -->
    <div class="toolbar">
      <div class="group">
        <div v-if="!isPrototypeView" class="segmented">
          <button :class="{ active: mode === 'browse' }" @click="mode = 'browse'">탐색 모드</button>
          <button :class="{ active: mode === 'select', selectActive: mode === 'select' }" @click="mode = 'select'">
            요소 선택 모드
          </button>
        </div>

        <select v-if="!isPrototypeView" :value="page" @change="onPageChange($event.target.value)" class="page-select">
          <option value="/">Home (/)</option>
          <option value="/concerts">Concerts (/concerts)</option>
          <option value="/news">News (/news)</option>
          <option value="/about">About (/about)</option>
          <option value="/projects">Projects (/projects)</option>
          <option value="/media">Media (/media)</option>
          <option value="/contact">Contact (/contact)</option>
          <option value="/shop">Shop (/shop)</option>
        </select>

        <div v-if="!isPrototypeView" class="segmented">
          <button :class="{ active: sourceMode === 'live' }" @click="sourceMode = 'live'">실시간 사이트</button>
          <button :class="{ active: sourceMode === 'mock' }" @click="sourceMode = 'mock'">내장 캔버스</button>
        </div>

        <span v-if="!isPrototypeView && sourceMode === 'live'" class="bridge-pill" :class="{ online: bridgeConnected }">
          <span class="b-dot"></span>
          {{ bridgeConnected ? '브릿지 연결됨' : '로컬 5173 대기 중' }}
        </span>

        <span v-else class="stage-pill">
          {{ isPrototypeView ? '인터랙티브 프로토타입 (샌드박스)' : activeJob?.status === 'PREVIEW_READY' ? '격리 프리뷰' : '공개 화면 Editor' }}
        </span>
      </div>

      <div class="segmented">
        <button :class="{ active: viewport === 'pc' }" @click="viewport = 'pc'">
          PC 1366 <span v-if="viewport === 'pc'" class="scale-tag">{{ Math.round(frameScale * 100) }}%</span>
        </button>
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

      <!-- 2. Live Twiiiins Frontend iframe (true 1366px PC / 390px Mobile viewport scaled to fit) -->
      <div v-else-if="sourceMode === 'live'" class="live-wrap">
        <div v-if="!bridgeConnected" class="bridge-tip">
          실시간 연결: <code>frontend/</code>에서 <code>VITE_STUDIO_BRIDGE=true VITE_DUMMY_DATA=true npm run dev</code> 실행 시 자동 연결됩니다.
        </div>
        <div class="scaled-box" :style="scaledBoxStyle">
          <iframe
            ref="liveFrame"
            class="paper-frame"
            :style="scaledIframeStyle"
            :src="liveBaseUrl + page"
            title="Twiiiins Live Editor Preview"
            @load="syncToLiveFrame"
          ></iframe>
        </div>
      </div>

      <!-- 3. Built-in Offline Fallback Canvas -->
      <div
        v-else
        class="paper"
        :class="{ selectMode: mode === 'select', mobile: viewport === 'mobile' }"
        :style="{ maxWidth: viewport === 'mobile' ? '390px' : '960px' }"
      >
        <div class="tw-header">
          <span class="tw-logo">TWIIIINS</span>
          <nav class="tw-nav">
            <button :class="{ current: page === '/about' }" @click="mode === 'browse' && onPageChange('/about')">ABOUT</button>
            <button :class="{ current: page === '/news' }" @click="mode === 'browse' && onPageChange('/news')">NEWS</button>
            <button :class="{ current: page === '/concert' }" @click="mode === 'browse' && onPageChange('/concert')">CONCERT</button>
            <span class="tw-lang">EN / DE</span>
          </nav>
        </div>

        <div class="tw-body" :class="{ stacked: viewport === 'mobile' }">
          <div class="tw-left">
            <div
              class="tw-title taggable"
              :class="{ tagged: isTagged('page-title') }"
              :style="{ color: pageMeta.color }"
              @click="onElementClick({ id: 'page-title', label: `페이지 제목 (${pageMeta.title})`, source: `src/views/${pageMeta.file}:14`, isDbBound: false })"
            >
              {{ pageMeta.title }}
            </div>
            <p
              class="tw-desc taggable"
              :class="{ tagged: isTagged('page-desc') }"
              @click="onElementClick({ id: 'page-desc', label: '페이지 소개 문구', source: `src/views/${pageMeta.file}:18`, isDbBound: false })"
            >
              Twiiiins official public page styled with website-design.md tokens.
            </p>
          </div>

          <div class="tw-right">
            <div
              class="tw-section-head taggable"
              :class="{ tagged: isTagged('section-head') }"
              @click="onElementClick({ id: 'section-head', label: 'Upcoming Events 소제목', source: 'src/components/ConcertSection.vue:9', isDbBound: false })"
            >
              UPCOMING EVENTS
            </div>

            <div
              class="tw-card taggable db-bound"
              :class="{ tagged: isTagged('db-concert-1') }"
              @click="onElementClick({ id: 'db-concert-1', label: '공연 카드 #1 (DB 연동)', source: 'src/components/ConcertSection.vue:24', isDbBound: true })"
            >
              <div class="tw-card-top">
                <span>14.12.2026 · 19:30</span>
                <span class="db-pill">DB 연동</span>
              </div>
              <div class="tw-card-title">Berlin Konzerthaus — Chamber Recital</div>
              <div class="tw-card-sub">Kleiner Saal, Gendarmenmarkt, Berlin</div>
            </div>

            <div
              class="tw-card taggable db-bound"
              :class="{ tagged: isTagged('db-concert-2') }"
              @click="onElementClick({ id: 'db-concert-2', label: '공연 카드 #2 (DB 연동)', source: 'src/components/ConcertSection.vue:24', isDbBound: true })"
            >
              <div class="tw-card-top">
                <span>22.01.2027 · 20:00</span>
                <span class="db-pill">DB 연동</span>
              </div>
              <div class="tw-card-title">Munich Gasteig HP8 — Winter Duo Evening</div>
              <div class="tw-card-sub">Isarphilharmonie, Munich</div>
            </div>

            <button
              class="tw-btn taggable"
              :class="{ tagged: isTagged('cta-btn') }"
              @click="onElementClick({ id: 'cta-btn', label: '공통 문의/티켓 버튼', source: 'src/components/common/BaseButton.vue:1', isDbBound: false })"
            >
              CONTACT FOR BOOKING
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';

const props = defineProps({
  page: { type: String, default: '/concerts' },
  tags: { type: Array, default: () => [] },
  activeJob: { type: Object, default: null }
});

const emit = defineEmits(['update:page', 'toggle-tag']);
const mode = ref('select');
const viewport = ref('pc');
const sourceMode = ref('live'); // default to live Twiiiins site
const bridgeConnected = ref(false);
const liveFrame = ref(null);
const stageEl = ref(null);
const stageWidth = ref(960);

const frameDims = computed(() =>
  viewport.value === 'mobile' ? { w: 390, h: 780 } : { w: 1366, h: 860 }
);

const frameScale = computed(() => {
  const avail = Math.max(320, stageWidth.value - 48);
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

const liveBaseUrl = (import.meta.env.VITE_TWIIIINS_PREVIEW_URL || 'http://localhost:5173').replace(/\/$/, '');

const isPrototypeView = computed(
  () => props.activeJob?.status === 'PROTOTYPE_REVIEW' && Boolean(props.activeJob?.prototypeHtml)
);

const pageMeta = computed(() => {
  if (props.page === '/news') return { title: 'NEWS', color: '#943C31', file: 'News.vue' };
  if (props.page === '/about') return { title: 'ABOUT', color: '#8B4513', file: 'About.vue' };
  if (props.page === '/projects') return { title: 'PROJECTS', color: '#5B8793', file: 'Projects.vue' };
  if (props.page === '/contact') return { title: 'CONTACT', color: '#815D47', file: 'Contact.vue' };
  if (props.page === '/shop') return { title: 'SHOP', color: '#60867E', file: 'Shop.vue' };
  return { title: 'CONCERT', color: '#9D8963', file: 'Concert.vue' };
});

function isTagged(id) {
  return props.tags.some((t) => t.id === id);
}

function onElementClick(tag) {
  if (mode.value !== 'select') return;
  emit('toggle-tag', tag);
}

function postToLive(payload) {
  const win = liveFrame.value?.contentWindow;
  if (!win) return;
  win.postMessage(payload, '*');
}

function syncToLiveFrame() {
  postToLive({ type: 'STUDIO_SET_MODE', mode: mode.value });
  postToLive({ type: 'STUDIO_SYNC_TAGS', tagIds: props.tags.map((t) => t.id) });
}

function onPageChange(nextPath) {
  emit('update:page', nextPath);
  if (sourceMode.value === 'live' && bridgeConnected.value) {
    postToLive({ type: 'STUDIO_NAVIGATE', path: nextPath });
  }
}

function onBridgeMessage(event) {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'STUDIO_BRIDGE_READY') {
    bridgeConnected.value = true;
    syncToLiveFrame();
  } else if (msg.type === 'STUDIO_ELEMENT_CLICKED' && msg.tag) {
    emit('toggle-tag', msg.tag);
  } else if (msg.type === 'STUDIO_ROUTE_CHANGED' && typeof msg.path === 'string') {
    if (!/^\/(admin|login)/i.test(msg.path) && msg.path !== props.page) {
      emit('update:page', msg.path);
    }
  }
}

watch(mode, () => {
  if (sourceMode.value === 'live') postToLive({ type: 'STUDIO_SET_MODE', mode: mode.value });
});

watch(
  () => props.tags,
  () => {
    if (sourceMode.value === 'live') {
      postToLive({ type: 'STUDIO_SYNC_TAGS', tagIds: props.tags.map((t) => t.id) });
    }
  },
  { deep: true }
);

watch(sourceMode, (val) => {
  if (val !== 'live') bridgeConnected.value = false;
});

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
.page-select {
  background: var(--obs-surface);
  border: 1px solid var(--obs-border);
  border-radius: var(--radius-sm);
  padding: 5px 10px;
  font-size: 11.5px;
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
.live-wrap {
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
.paper {
  width: 100%;
  background: #FFFFFF;
  color: #1E1D1D;
  border-radius: var(--radius-md);
  overflow: hidden;
  font-family: 'Jost', -apple-system, sans-serif;
  transition: max-width 0.2s ease;
}
.tw-header {
  padding: 18px 24px;
  border-bottom: 1px solid #E0E0E0;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.tw-logo {
  letter-spacing: 0.18em;
  font-weight: 300;
  font-size: 18px;
}
.tw-nav {
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: 12px;
  letter-spacing: 0.08em;
}
.tw-nav button {
  background: none;
  border: none;
  color: #555;
  padding: 0;
}
.tw-nav button.current {
  color: #1E1D1D;
  text-decoration: underline;
  text-underline-offset: 4px;
}
.tw-lang {
  color: #815D47;
}
.tw-body {
  padding: 32px 28px;
  display: grid;
  grid-template-columns: 1fr 2fr;
  gap: 32px;
}
.tw-body.stacked {
  grid-template-columns: 1fr;
  gap: 20px;
}
.tw-title {
  font-size: 38px;
  font-weight: 400;
  letter-spacing: 0.12em;
  line-height: 1;
  display: inline-block;
  padding: 4px 6px;
  border-radius: 4px;
}
.tw-desc {
  margin-top: 14px;
  font-size: 13px;
  color: #666;
  padding: 4px 6px;
  border-radius: 4px;
}
.tw-right {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.tw-section-head {
  font-size: 12px;
  letter-spacing: 0.14em;
  color: #555;
  border-bottom: 1px solid #E0E0E0;
  padding: 4px 4px 8px;
}
.tw-card {
  padding: 14px 16px;
  background: #F8F8F8;
  border: 1px solid #E0E0E0;
  border-radius: 6px;
}
.tw-card-top {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: #555;
  margin-bottom: 4px;
}
.db-pill {
  font-size: 10px;
  padding: 1px 7px;
  border-radius: 999px;
  background: #DBEAFE;
  color: #1D4ED8;
}
.tw-card-title {
  font-size: 15px;
  font-weight: 500;
  color: #1E1D1D;
}
.tw-card-sub {
  font-size: 12.5px;
  color: #666;
}
.tw-btn {
  align-self: flex-start;
  margin-top: 6px;
  padding: 10px 20px;
  border: 1px solid #815D47;
  background: #FFFFFF;
  color: #815D47;
  font-size: 12px;
  letter-spacing: 0.1em;
}
.selectMode .taggable {
  cursor: crosshair;
  transition: outline 0.12s ease, background-color 0.12s ease;
}
.selectMode .taggable:hover {
  outline: 2px dashed #815D47;
  outline-offset: 3px;
}
.selectMode .taggable.db-bound:hover {
  outline-color: #2563EB;
}
.selectMode .taggable.tagged {
  outline: 2px solid #943C31;
  outline-offset: 3px;
  background-color: rgba(148, 60, 49, 0.06);
}
</style>
