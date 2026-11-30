<template>
  <div class="news-page">
    <h1 class="website-page-title news-page-title">{{ t('NEWS') }}</h1>
    <div class="news-page-body">
      <NewsletterSignup />

      <p v-if="loadFailed" class="news-status" role="status">{{ t('News could not be loaded.') }}</p>
      <p v-else-if="!loading && !newsList.length" class="news-status">{{ t('No news yet.') }}</p>
      <div class="news-list" :aria-busy="loading">
        <article v-for="news in newsList" :id="`news-${news.id}`" :key="news.id" class="news-item">
          <h2>
            <button class="news-preview" type="button" :aria-expanded="news.expanded"
              :aria-controls="`news-details-${news.id}`" @click="toggleNews(news.id)">
              <img v-if="news.imageUrls[0]" class="news-thumbnail" :src="news.imageUrls[0]"
                :srcset="getImageSrcset(news.imageUrls[0])" sizes="(max-width: 48rem) 120px, 192px"
                width="192" height="128" alt="" loading="lazy" decoding="async"
                @error="handleResponsiveImageError($event, news.imageUrls[0])">
              <span class="news-content">
                <time v-if="news.date" class="news-date" :datetime="news.date">{{ formatNewsDate(news.date) }}</time>
                <span class="news-title">{{ newsTitle(news) }}<span v-if="newsPdf(news)" class="news-pdf-badge">PDF</span></span>
              </span>
              <svg class="news-expand" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </button>
          </h2>

          <div :id="`news-details-${news.id}`" :hidden="!news.expanded" class="news-details">
            <template v-if="news.expanded">
              <div v-if="news.bodyEn || news.bodyDe" class="news-description news-rich" v-html="newsBodyForDisplay(news)"></div>
              <p v-else-if="news.description" class="news-description">{{ translateContent('news', 'description', news.description, news) }}</p>
              <section v-if="newsPdf(news)" class="news-pdf-viewer" :aria-label="t('Newsletter PDF preview')">
                <div class="news-pdf-toolbar">
                  <span class="news-pdf-filename">{{ newsPdf(news).filename || `${newsTitle(news)}.pdf` }}</span>
                  <div class="news-pdf-actions">
                    <a class="news-pdf-button" :href="newsPdf(news).url" target="_blank" rel="noopener noreferrer">{{ t('Open PDF') }} ↗</a>
                    <a class="news-pdf-button news-pdf-download" :href="newsPdf(news).url" :download="newsPdf(news).filename || 'TWIIIINS-Newsletter.pdf'">{{ t('Download PDF') }}</a>
                  </div>
                </div>
                <iframe
                  class="news-pdf-frame"
                  :src="newsPdf(news).url"
                  :title="`${newsTitle(news)} — ${t('Newsletter PDF preview')}`"
                  loading="lazy"
                ></iframe>
              </section>
              <p v-for="(url, index) in news.videoUrls || []" :key="url">
                <a :href="url" target="_blank" rel="noopener noreferrer">{{ t('Watch video') }} {{ index + 1 }} ↗</a>
              </p>
              <div v-if="news.imageUrls.length" class="news-images">
                <ImageGrid :images="news.imageUrls" :alt-text-prefix="newsTitle(news)" mobile-aspect-ratio="16 / 9" />
              </div>
            </template>
          </div>
        </article>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onUnmounted, watch } from 'vue'
import { isNavigationFailure, NavigationFailureType, useRoute, useRouter } from 'vue-router'
import { ImageGrid } from '../components/common'
import NewsletterSignup from '../components/common/NewsletterSignup.vue'
import { usePublicNews } from '../composables/usePublicNews'
import { websiteLanguage } from '../composables/useWebsitePreferences'
import { newsBody, newsPdf, newsTitle, t, translateContent } from '../composables/useWebsiteTranslation'
import { getImageSrcset, handleResponsiveImageError } from '../utils/responsiveImages'

const route = useRoute()
const router = useRouter()
const linkedNewsId = computed(() => route.name === 'News' && typeof route.query.newsId === 'string' ? route.query.newsId : '')
const { newsList, loading, loadFailed, refreshNews, toggleNews } = usePublicNews(linkedNewsId)

watch(() => route.query.lang, lang => {
  if (route.name === 'News' && ['en', 'de'].includes(lang)) websiteLanguage.value = lang
}, { immediate: true })

watch(() => newsList.value.find(news => String(news.id) === linkedNewsId.value)?.id, id => {
  if (id != null && !route.hash) document.getElementById(`news-${id}`)?.scrollIntoView()
}, { flush: 'post' })

// Reselecting News loads the current public list even if the URL is already /news.
const removeNavigationHook = router.afterEach((to, _, failure) => {
  if (to.name === 'News' && !linkedNewsId.value && isNavigationFailure(failure, NavigationFailureType.duplicated)) {
    refreshNews()
  }
})
onUnmounted(removeNavigationHook)

function isProseParagraph(element) {
  if (!element?.matches('p') || !element.textContent.trim() || element.querySelector('a[href]')) return false
  const emphasis = element.firstElementChild
  return emphasis?.tagName !== 'STRONG' || emphasis.textContent.trim() !== element.textContent.trim()
}

function newsBodyForDisplay(news) {
  const template = document.createElement('template')
  template.innerHTML = newsBody(news)

  // The published HTML can contain formatting newlines and empty paragraphs between prose blocks.
  for (const paragraph of template.content.children) {
    if (!isProseParagraph(paragraph)) continue
    const spacers = []
    let next = paragraph.nextSibling
    while (next && (
      (next.nodeType === Node.TEXT_NODE && !next.textContent.trim())
      || (next.nodeType === Node.ELEMENT_NODE && next.matches('p:empty'))
    )) {
      spacers.push(next)
      next = next.nextSibling
    }
    if (next?.nodeType === Node.ELEMENT_NODE && isProseParagraph(next)) {
      spacers.forEach(node => node.remove())
    }
  }
  return template.innerHTML
}

function formatNewsDate(date) {
  // The API publishes a calendar date. Keep the same day in every time zone.
  return date.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3.$2.$1')
}
</script>

<style scoped>
.news-page {
  display: grid;
  grid-template-columns: minmax(max-content, 1fr) minmax(0, 2.2fr);
  align-items: start;
  gap: clamp(1.5rem, 4.7vw, 4rem);
  padding: 5rem clamp(1.5rem, 4.7vw, 4rem) var(--website-footer-space) 2rem;
}

.news-page-title {
  position: sticky;
  top: calc(var(--navbar-height) + 1.5rem);
  color: #943c31;
}

.news-page-body {
  width: 100%;
  max-width: 58rem;
  min-width: 0;
  justify-self: end;
}

.newsletter-signup { margin: 0 0 clamp(1.5rem, 4vw, 2.75rem); padding-top: var(--website-page-copy-inset); }
.news-status { margin: 1rem 0; color: var(--color-text-secondary); }
.news-list { display: grid; gap: 0.875rem; }

.news-item {
  scroll-margin-top: calc(var(--navbar-height) + 0.75rem);
}

.news-item h2 { margin: 0; font: inherit; }

.news-preview {
  display: flex;
  align-items: center;
  gap: clamp(0.65rem, 2.5vw, 1.5rem);
  width: 100%;
  min-height: 5rem;
  padding: clamp(0.65rem, 2vw, 1rem);
  border: 0;
  background: transparent;
  color: var(--color-text);
  font: inherit;
  text-align: start;
  cursor: pointer;
}

.news-preview:hover { background: var(--color-background-soft); }
.news-preview:focus-visible { outline: 2px solid #815d47; outline-offset: -2px; }

.news-thumbnail {
  display: block;
  width: clamp(4.75rem, 29vw, 12rem);
  height: auto;
  aspect-ratio: 3 / 2;
  flex-shrink: 0;
  object-fit: cover;
  border-radius: 0.125rem;
}

.news-content { display: grid; flex: 1; gap: 0.25rem; min-width: 0; }
.news-date { color: var(--color-text-secondary); font-size: 0.9rem; font-variant-numeric: tabular-nums; }
.news-title {
  color: var(--color-text-secondary);
  font-size: 1.1rem;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.news-expand { flex-shrink: 0; }
.news-preview[aria-expanded='true'] .news-expand { transform: rotate(180deg); }

.news-details {
  padding: clamp(1rem, 3vw, 2rem);
  border-top: 1px solid var(--color-border);
  background: var(--color-background-soft);
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.news-details a, .news-rich :deep(a) { color: #815d47; text-decoration: underline; }
.news-description { margin: 0 0 1rem; white-space: pre-line; }
.news-rich :deep(p) { margin: 0.7rem 0; }
.news-rich :deep(ul), .news-rich :deep(ol) { padding-left: 1.5rem; }
.news-images { margin-top: 1.5rem; }
.news-pdf-badge {
  display: inline-block;
  margin-inline-start: 0.5rem;
  padding: 0.1rem 0.4rem;
  border-radius: 0.2rem;
  background: #943c31;
  color: #fff;
  font-size: 0.72rem;
  font-weight: 600;
  vertical-align: middle;
}
.news-pdf-viewer { margin: 1.25rem 0; border: 1px solid var(--color-border); background: #fff; }
.news-pdf-toolbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-background-soft);
}
.news-pdf-filename { font-size: 0.9rem; font-weight: 500; color: var(--color-text); overflow-wrap: anywhere; }
.news-pdf-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.news-pdf-button {
  display: inline-flex;
  align-items: center;
  padding: 0.45rem 0.85rem;
  background: #943c31;
  color: #fff !important;
  text-decoration: none !important;
  font-size: 0.875rem;
  font-weight: 600;
}
.news-pdf-download {
  background: transparent;
  color: #943c31 !important;
  border: 1px solid #943c31;
}
.news-pdf-frame { display: block; width: 100%; height: min(78vh, 52rem); border: 0; background: #fff; }

@media (max-width: 48rem) {
  .news-page {
    grid-template-columns: minmax(0, 1fr);
    gap: 2rem;
    padding: 4rem 1.5rem var(--website-footer-space);
  }

  .news-page-title { position: static; }
  .news-page-body { justify-self: stretch; }
  .newsletter-signup { padding-top: 0; }
  .news-thumbnail { width: clamp(4.75rem, 27vw, 7.5rem); }
  .news-title { font-size: 1.125rem; line-height: 1.4; }
  .news-expand { width: 1rem; height: 1rem; }
}

</style>
