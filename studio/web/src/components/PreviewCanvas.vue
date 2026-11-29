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

        <select v-if="!isPrototypeView" :value="page" @change="$emit('update:page', $event.target.value)" class="page-select">
          <option value="/concert">Concert (/concert)</option>
          <option value="/news">News (/news)</option>
          <option value="/about">About (/about)</option>
        </select>

        <span class="stage-pill">
          {{ isPrototypeView ? '인터랙티브 프로토타입 (샌드박스)' : activeJob?.status === 'PREVIEW_READY' ? '격리 프리뷰' : '공개 화면 Editor' }}
        </span>
      </div>

      <div class="segmented">
        <button :class="{ active: viewport === 'pc' }" @click="viewport = 'pc'">PC 1366</button>
        <button :class="{ active: viewport === 'mobile' }" @click="viewport = 'mobile'">모바일 390</button>
      </div>
    </div>

    <!-- Luminous White Stage inside Obsidian Backdrop -->
    <div class="stage">
      <!-- Sandboxed Prototype iframe (Path 2) -->
      <iframe
        v-if="isPrototypeView"
        class="paper-frame"
        :style="{ maxWidth: viewport === 'mobile' ? '390px' : '960px' }"
        sandbox="allow-scripts"
        :srcdoc="activeJob.prototypeHtml"
        title="Twiiiins Interactive Prototype"
      ></iframe>

      <!-- Twiiiins Public Page Canvas (Editor / Preview) -->
      <div
        v-else
        class="paper"
        :class="{ selectMode: mode === 'select', mobile: viewport === 'mobile' }"
        :style="{ maxWidth: viewport === 'mobile' ? '390px' : '960px' }"
      >
        <div class="tw-header">
          <span class="tw-logo">TWIIIINS</span>
          <nav class="tw-nav">
            <button :class="{ current: page === '/about' }" @click="mode === 'browse' && $emit('update:page', '/about')">ABOUT</button>
            <button :class="{ current: page === '/news' }" @click="mode === 'browse' && $emit('update:page', '/news')">NEWS</button>
            <button :class="{ current: page === '/concert' }" @click="mode === 'browse' && $emit('update:page', '/concert')">CONCERT</button>
            <span class="tw-lang">EN / DE</span>
          </nav>
        </div>

        <div class="tw-body" :class="{ stacked: viewport === 'mobile' }">
          <div class="tw-left">
            <div
              class="tw-title taggable"
              :class="{ tagged: isTagged('page-title') }"
              :style="{ color: pageMeta.color }"
              @click="onElementClick({ id: 'page-title', label: `페이지 제목 (${pageMeta.title})`, source: `views/${pageMeta.file}:14`, isDbBound: false })"
            >
              {{ pageMeta.title }}
            </div>
            <p
              class="tw-desc taggable"
              :class="{ tagged: isTagged('page-desc') }"
              @click="onElementClick({ id: 'page-desc', label: '페이지 소개 문구', source: `views/${pageMeta.file}:18`, isDbBound: false })"
            >
              Twiiiins official public page styled with website-design.md tokens.
            </p>
          </div>

          <div class="tw-right">
            <div
              class="tw-section-head taggable"
              :class="{ tagged: isTagged('section-head') }"
              @click="onElementClick({ id: 'section-head', label: 'Upcoming Events 소제목', source: 'ConcertSection.vue:9', isDbBound: false })"
            >
              UPCOMING EVENTS
            </div>

            <!-- DB-Bound Concert Card: taggable for UI format OR Path 0 content intent (#35) -->
            <div
              class="tw-card taggable db-bound"
              :class="{ tagged: isTagged('db-concert-1') }"
              @click="onElementClick({ id: 'db-concert-1', label: '공연 카드 #1 (DB 연동)', source: 'ConcertSection.vue · concerts#42', isDbBound: true })"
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
              @click="onElementClick({ id: 'db-concert-2', label: '공연 카드 #2 (DB 연동)', source: 'ConcertSection.vue · concerts#43', isDbBound: true })"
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
              @click="onElementClick({ id: 'cta-btn', label: '공통 문의/티켓 버튼', source: 'common/BaseButton.vue', isDbBound: false })"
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
import { ref, computed } from 'vue';

const props = defineProps({
  page: { type: String, default: '/concert' },
  tags: { type: Array, default: () => [] },
  activeJob: { type: Object, default: null }
});

const emit = defineEmits(['update:page', 'toggle-tag']);
const mode = ref('select');
const viewport = ref('pc');

const isPrototypeView = computed(
  () => props.activeJob?.status === 'PROTOTYPE_REVIEW' && Boolean(props.activeJob?.prototypeHtml)
);

const pageMeta = computed(() => {
  if (props.page === '/news') return { title: 'NEWS', color: '#943C31', file: 'News.vue' };
  if (props.page === '/about') return { title: 'ABOUT', color: '#8B4513', file: 'About.vue' };
  return { title: 'CONCERT', color: '#9D8963', file: 'Concert.vue' };
});

function isTagged(id) {
  return props.tags.some((t) => t.id === id);
}

function onElementClick(tag) {
  if (mode.value !== 'select') return;
  emit('toggle-tag', tag);
}
</script>

<style scoped>
.canvas-pane {
  display: flex;
  flex-direction: column;
  background: var(--obs-stage);
  min-height: 0;
}
.toolbar {
  height: 46px;
  padding: 0 16px;
  background: var(--obs-bg);
  border-bottom: 1px solid var(--obs-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.group {
  display: flex;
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
.stage-pill {
  font-size: 11px;
  color: var(--obs-muted);
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--obs-border);
}
.stage {
  flex: 1;
  overflow: auto;
  padding: 28px 24px;
  display: flex;
  justify-content: center;
  align-items: flex-start;
}
.paper-frame {
  width: 100%;
  height: 540px;
  border: 1px solid var(--obs-border);
  border-radius: var(--radius-md);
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
