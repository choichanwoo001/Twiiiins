<template>
  <div class="home fullpage-scroll" ref="scrollContainer">
    <!-- 히어로 섹션 (메인 이미지) -->
    <section id="home-intro" class="hero-section">
      <div class="hero-image">
        <picture>
          <source media="(max-width: 64rem)" :srcset="homeSrcset" sizes="192vw">
          <img
            :src="homeImg1920"
            :srcset="homeSrcset"
            sizes="100vw"
            width="1920"
            height="1080"
            :alt="t('Dowon Kim and Linus Shastri holding their violins in a lively pose')"
            fetchpriority="high"
            loading="eager"
            decoding="async"
          >
        </picture>
        <p class="hero-description">{{ t('TWIIIINS are a modern, dynamic violin duo with influences spanning folk, pop, classical, funk, jazz, rock, and cinematic elements.') }}</p>
      </div>
    </section>

    <div class="page-indicators">
      <button
        v-for="(section, index) in sections"
        :key="section.id"
        type="button"
        class="indicator"
        :class="{ active: currentSection === index }"
        :aria-label="t(section.label)"
        :aria-controls="section.id"
        :aria-current="currentSection === index ? 'true' : undefined"
        @click="scrollToSection(index)"
      ></button>
    </div>

    <!-- 이벤트 섹션 (붉은색 배경) -->
    <section id="home-events" class="events-section">
      <div class="events-container">
        <h2 class="events-title">{{ t('UPCOMING EVENTS') }}</h2>
        <div class="events-list" v-if="events && events.length > 0">
          <div class="event-item" v-for="event in events" :key="event.id">
            <div class="event-date">
              <span>{{ event.dateMonthDay }}</span>
              <span>{{ event.dateYear }}</span>
            </div>
            <div class="event-info">
              <div class="event-location">{{ event.location }}</div>
              <div class="event-name">{{ event.name }}</div>
            </div>
            <RouterLink to="/concerts" class="event-arrow" :aria-label="`${t('CONCERTS')} · ${event.location} · ${event.date}`">
              <span aria-hidden="true">↗</span>
            </RouterLink>
          </div>
        </div>
        <div v-else class="no-events">
          <p>{{ t('No upcoming events.') }}</p>
        </div>
      </div>
    </section>

  </div>
</template>

<script setup>
import { t, websiteLocale, translateContent } from '../composables/useWebsiteTranslation'
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useConcertStore } from '../stores'
import { formatDate } from '../utils/commonHelpers'
import { logError } from '../utils/errorHandler'

// 이미지 리소스 임포트
import homeImg1280 from '../imgs/optimized/home-photo-1280.webp'
import homeImg1920 from '../imgs/optimized/home-photo-1920.webp'

const homeSrcset = `${homeImg1280} 1280w, ${homeImg1920} 1920w`

// 스토어 사용
const concertStore = useConcertStore()

// 이벤트 데이터 (스토어에서 가져온 데이터를 변환)
const events = computed(() => {
  return concertStore.upcomingConcerts
    .map(concert => {
      // 날짜 포맷팅: "July 30, 2026"
      const dateObj = new Date(concert.date);
      // 날짜 부분: "July 30,"
      const monthDay = new Intl.DateTimeFormat(websiteLocale.value, { month: 'long', day: 'numeric' }).format(dateObj) + (websiteLocale.value === 'en-US' ? ',' : '');
      // 연도 부분: "2026"
      const year = dateObj.getFullYear();
      
      return {
        id: concert.id,
        date: formatDate(concert.date, 'date', websiteLocale.value),
        dateMonthDay: monthDay,
        dateYear: year,
        dateValue: dateObj, 
        location: translateContent('concerts', 'location', concert.location, concert),
        name: translateContent('concerts', 'name', concert.name, concert)
      }
    })
    .sort((a, b) => a.dateValue - b.dateValue) // 오름차순 정렬 (가장 이른 날짜가 위로)
})

// 콘서트 데이터 로드
const loadEvents = async () => {
  try {
    await concertStore.loadConcerts()
  } catch (error) {
    // API 호출 실패해도 화면은 표시되도록 함
    logError(error, '공연 정보 로드')
  }
}

// 페이지 인디케이터 관련
const scrollContainer = ref(null)
const currentSection = ref(0)
const sections = [
  { id: 'home-intro', label: 'Introduction' },
  { id: 'home-events', label: 'Upcoming Events' },
]

// 섹션으로 스크롤하는 함수
const scrollToSection = (index) => {
  if (scrollContainer.value) {
    scrollContainer.value.scrollTo({
      top: index * window.innerHeight,
      behavior: 'smooth'
    })
  }
}

// 스크롤 이벤트 리스너
const handleScroll = () => {
  if (scrollContainer.value) {
    const scrollTop = scrollContainer.value.scrollTop
    const sectionHeight = window.innerHeight
    const newSection = Math.round(scrollTop / sectionHeight)
    currentSection.value = Math.min(newSection, sections.length - 1)
    
    // 현재 섹션에 따라 body에 클래스 추가/제거
    if (currentSection.value === 1) {
      document.body.classList.add('events-section-active')
    } else {
      document.body.classList.remove('events-section-active')
    }
  }
}

// 페이지 진입 시 body에 클래스 추가, 페이지 나갈 때 제거
onMounted(() => {
  document.body.classList.add('has-fullpage-scroll')
  if (scrollContainer.value) {
    scrollContainer.value.addEventListener('scroll', handleScroll)
  }
  loadEvents() // 이벤트 데이터 로드
})

onUnmounted(() => {
  document.body.classList.remove('has-fullpage-scroll')
  document.body.classList.remove('events-section-active')
  if (scrollContainer.value) {
    scrollContainer.value.removeEventListener('scroll', handleScroll)
  }
})
</script>

<style scoped>
/* 풀페이지 스크롤 컨테이너 */
.fullpage-scroll {
  scroll-snap-type: y mandatory;
  overflow-y: scroll;
  height: 100dvh; /* 모바일 주소창 대응 */
  position: relative;
  z-index: 1;
}

/* 스크롤바 숨기기 */
.fullpage-scroll::-webkit-scrollbar {
  display: none;
}

.fullpage-scroll {
  -ms-overflow-style: none;
  scrollbar-width: none;
}

/* 히어로 섹션 */
.hero-section {
  background-color: #cec9c3;
  height: 100dvh; /* 모바일 주소창 대응 */
  scroll-snap-align: start;
  position: relative;
  overflow: hidden;
  margin-top: 0;
}

.hero-image {
  width: 100%;
  height: 100%;
}



.hero-image picture {
  display: block;
  width: 100%;
  height: 100%;
}

.hero-image img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
}

.hero-description {
  position: absolute;
  right: 7%;
  bottom: 13.5%;
  width: 39%;
  margin: 0;
  color: #9e3e40;
  text-align: right;
  font-size: clamp(1.5rem, 2.8vw, 3.5rem);
  font-weight: 500;
  line-height: 1.45;
}

/* 이벤트 섹션 */
.events-section {
  height: 100dvh; /* 모바일 주소창 대응 */
  scroll-snap-align: start;
  background-color: #943C31;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  position: relative;
  z-index: 2; /* Hero 이미지 위에 확실히 올라오도록 설정 */
  /* 하단 SNS 바(fixed, ~2.5rem) 높이 보정 → flex 중심이 실제 가시 영역 중앙으로 */
  padding-bottom: 2.5rem;
  box-sizing: border-box;
}

.events-container {
  --event-gap: 2.5rem;
  max-width: 50rem;
  padding: 1.5rem;
  width: 90%;
  max-height: calc(100dvh - 8rem - 2.5rem); /* 하단 SNS 바 보정 포함 */
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.events-title {
  font-size: 1.8rem;
  font-weight: bold;
  margin-bottom: 1.5rem;
  letter-spacing: 0.0625rem;
  text-align: left;
  margin-left: 14.25rem;
  flex-shrink: 0;
}

.events-list {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  max-height: calc(100dvh - 14rem - 2.5rem); /* 하단 SNS 바 보정 포함 */
  overflow-y: auto;
  padding-right: 0.5rem;
  -ms-overflow-style: none;
  scrollbar-width: none;
}

.events-list::-webkit-scrollbar {
  display: none;
}

.event-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 0.5rem 0;
  transition: opacity 0.3s ease;
  gap: 1rem;
  flex: 0 0 auto;
  box-sizing: border-box;
}

.event-item:hover {
  opacity: 0.8;
}

.event-date {
  font-size: 0.9rem;
  font-weight: 500;
  width: 12rem;
  min-width: 12rem;
  text-align: left;
  flex-shrink: 0;
  margin-right: 1.25rem;
  white-space: nowrap;
}

.event-info {
  flex: 1;
  text-align: left;
  min-width: 0;
  padding-left: 0;
}

.event-location {
  font-size: 0.85rem;
  margin-bottom: 0.3rem;
  line-height: 1.3;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
}

.event-name {
  font-size: 1rem;
  font-weight: bold;
  line-height: 1.2;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
}

.event-arrow {
  color: inherit;
  text-decoration: none;
  font-size: 1.5rem; /* 화살표 크기 키움 */
  font-weight: 300; /* 얇게 */
  min-width: 1.5rem;
  text-align: right;
  flex-shrink: 0;
  cursor: pointer;
  transition: all 0.3s ease;
  transform: rotate(0deg); /* 초기 상태 */
}
.event-arrow:focus-visible, .indicator:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }

.event-arrow:hover {
  transform: scale(1.2) translate(2px, -2px); /* 호버 시 우상단으로 살짝 이동 */
  color: #ffd700;
}

/* 페이지 인디케이터 */
.page-indicators {
  position: fixed;
  right: 2rem;
  top: 50%;
  transform: translateY(-50%);
  z-index: 1000;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.indicator {
  width: 0.75rem;
  height: 0.75rem;
  background: rgba(255, 255, 255, 0.5);
  cursor: pointer;
  transition: all 0.3s ease;
  border: 0.125rem solid rgba(255, 255, 255, 0.8);
  border-radius: 50%;
}

.indicator:hover {
  background: rgba(255, 255, 255, 0.8);
  transform: scale(1.2);
}

.indicator.active {
  background: rgba(255, 255, 255, 1);
  transform: scale(1.3);
  box-shadow: 0 0 0.625rem rgba(255, 255, 255, 0.5);
}

.no-events {
  text-align: center;
  color: rgba(255, 255, 255, 0.8);
  padding: 2rem;
}

.no-events p {
  font-size: 1rem;
}

/* 모바일 반응형 스타일 */
/* 모바일 반응형 스타일 */
@media (max-width: 48rem) {
  .events-title {
    margin-left: 0;
    text-align: center;
    font-size: 1.2rem;
    margin-bottom: 2rem; /* 간격 조정 */
    font-weight: 350;
    letter-spacing: 0.05rem;
    width: 100%;
    flex-shrink: 0; /* 크기 줄어들지 않도록 설정 */
  }

  .events-container {
    width: 85%;
    max-width: 100%;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - 7rem);
    justify-content: center;
    padding-top: 1rem;
    padding-bottom: 1rem;
    margin: 0 auto;
    overflow: hidden;
    --event-gap: 1.5rem;
  }

  .events-list {
    width: 100%;
    gap: 2rem;
    overflow-y: auto; /* 내부 스크롤 허용 */
    flex: 0 1 auto;
    max-height: calc(100dvh - 13rem);
    padding-right: 0.5rem; /* 스크롤 공간 */
    
    /* 스크롤바 숨기기 */
    -ms-overflow-style: none; /* IE and Edge */
    scrollbar-width: none; /* Firefox */
  }

  .events-list::-webkit-scrollbar {
    display: none;
  }

  .event-item {
    align-items: flex-start;
    padding: 0;
    justify-content: flex-start;
    width: 100%;
    position: relative;
    flex: 0 0 auto;
  }

  .event-date {
    min-width: 4.5rem;
    width: 4.5rem;
    font-size: 0.75rem;
    margin-right: 1.2rem;
    line-height: 1.6;
    white-space: normal;
    display: flex;
    flex-direction: column;
    text-align: left;
    color: rgba(255, 255, 255, 0.9);
    font-weight: 300;
  }

  .event-info {
    font-size: 0.8rem;
    line-height: 1.6;
    padding-top: 0;
    flex: 1;
    min-width: 0;
    padding-right: 2rem;
  }

  .event-location {
    font-size: 0.8rem;
    margin-bottom: 0.2rem;
    font-weight: 300;
    line-height: 1.3;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }
  
  .event-name {
    font-size: 0.8rem;
    font-weight: 300;
    line-height: 1.3;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }
  
  .event-arrow {
    position: absolute;
    right: 0;
    top: 0;
    margin-left: 0;
    font-size: 1.2rem;
    font-weight: 100;
  }
  
  /* 모바일에서 인디케이터 숨김 */
  .page-indicators {
    display: none;
  }
  
}

/* Portrait compositions keep both musicians visible on tablets and phones. */
@media (max-width: 64rem) {
  .page-indicators {
    display: none;
  }

  .hero-image {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0;
    padding: calc(var(--navbar-height) + env(safe-area-inset-top, 0px)) 0 calc(5rem + env(safe-area-inset-bottom, 0px));
  }

  .hero-image picture {
    width: auto;
    max-width: 100%;
    aspect-ratio: 1000 / 1080;
    height: min(108vw, 32rem, calc(100dvh - var(--navbar-height) - 13rem));
    overflow: hidden;
    position: relative;
    flex-shrink: 0;
    mask-image: linear-gradient(to right, transparent, #000 4%, #000 96%, transparent);
  }

  .hero-image img {
    /* Keep the full photo's duo centered inside the existing portrait frame. */
    position: absolute;
    top: 0;
    left: -11%;
    width: 192%;
    max-width: none;
    height: 100%;
    object-fit: cover;
    mask-image: linear-gradient(to bottom, transparent, #000 4%, #000 96%, transparent);
  }

  .hero-description {
    position: static;
    width: auto;
    height: auto;
    margin: -0.25rem 0 0;
    padding: 0 1.5rem;
    overflow: visible;
    clip-path: none;
    max-width: 28rem;
    color: #9e3e40;
    text-align: center;
    font-size: clamp(1rem, 4.4vw, 1.35rem);
    font-weight: 500;
    line-height: 1.4;
  }
}
</style>

