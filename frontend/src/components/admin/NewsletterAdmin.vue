<template>
  <div class="newsletter-admin">
    <nav class="newsletter-nav" aria-label="뉴스레터 관리"><button v-for="tab in tabs" :key="tab.key" :class="{ active: section === tab.key }" :aria-pressed="section === tab.key" @click="section = tab.key">{{ tab.label }}</button></nav>
    <div v-if="busy || message" class="operation-feedback" :class="[operationState, { 'saved-feedback': savedFeedback }]" :role="operationState === 'error' ? 'alert' : 'status'" :aria-live="operationState === 'error' ? 'assertive' : 'polite'" aria-atomic="true">
      <strong>{{ busy ? busyLabel : operationState === 'error' ? '처리 실패' : '처리 완료' }}</strong>
      <progress v-if="busy" aria-label="처리 진행 중"></progress>
      <p v-else>{{ message }}</p>
      <router-link v-if="!busy && operationState === 'success' && publishedId" :to="`/media?section=news&newsId=${publishedId}`" target="_blank" rel="noopener">게시글 확인 ↗</router-link>
      <button v-if="!busy" type="button" @click="message = ''" aria-label="처리 알림 닫기">닫기</button>
    </div>
    <details v-if="settings.available === false" class="notice warning">
      <summary>메일 발송을 사용할 수 없습니다</summary>
      <p>초안 작성과 News 게시는 가능합니다.</p>
      <ul v-if="settings.configurationIssues?.length" class="configuration-issues">
        <li v-for="issue in settings.configurationIssues" :key="issue">{{ configurationIssueLabel(issue) }}</li>
      </ul>
      <button type="button" :disabled="busy" @click="run(refresh)">발송 상태 새로고침</button>
    </details>
    <p v-if="settings.localMailboxUrl" class="notice">로컬에서는 환영·테스트·뉴스레터 메일이 외부 이메일 대신 로컬 메일함에 도착합니다. <a :href="settings.localMailboxUrl" target="_blank" rel="noopener">로컬 메일함 열기</a></p>
    <p v-if="settings.paused" class="notice warning">발송 중지: {{ settings.pauseReason }} <button :disabled="busy || !settings.available" @click="run(async () => { await service.resume(); await refresh() }, '발송을 재개했습니다.')">발송 재개</button></p>

    <section v-if="section === 'news'">
      <div class="workspace-heading">
        <h2 ref="editorHeading" tabindex="-1">{{ form.id ? '뉴스레터 수정' : '새 뉴스레터' }}</h2>
        <div class="workspace-actions">
          <button type="button" :disabled="busy || confirmOpen" @click="savedHeading?.focus()">저장한 글 보기</button>
          <button v-if="form.id" type="button" :disabled="busy || confirmOpen" @click="reset">새 글 작성</button>
        </div>
      </div>
      <div class="compose-layout">
      <form class="compose" :aria-busy="busy" @submit.prevent="run(save, '서버에 저장했습니다.', '글 저장 중…')">
        <fieldset class="compose-fields" :disabled="busy || confirmOpen"><NewsletterFields v-model="form" v-model:language="language" :busy="busy || confirmOpen" :uploading="uploading" :uploading-pdf="uploadingPdf" @upload="upload" @upload-pdf="uploadPdf" /></fieldset>
        <section class="action-group"><h3>1. 초안 저장 · 화면 확인</h3><p>작성 내용을 저장하거나 메일 화면을 확인합니다. 구독자에게 보내지 않습니다.</p><div class="row"><button :disabled="busy">저장</button><button type="button" :disabled="busy" @click="preview">메일 미리보기</button></div></section>
        <section v-if="settings.testRecipients?.length" class="action-group"><h3>2. 테스트 메일</h3><p>선택한 테스트 주소 한 곳으로 현재 언어의 메일을 보냅니다.</p><div class="row"><label>테스트 수신 주소<select v-model="testEmail"><option v-for="email in settings.testRecipients" :key="email">{{ email }}</option></select></label><button type="button" :disabled="busy || !settings.available || !testEmail || settings.paused" @click="run(async () => { await save(); await service.test(form.id, language, testEmail) }, '테스트 메일을 대기열에 등록했습니다.')">{{ language.toUpperCase() }} 테스트 발송</button></div></section>
        <section class="action-group publish-group">
          <h3>3. 게시 · 구독자 발송</h3>
          <div class="row publication-actions">
            <label>게시·발송 방식
              <select v-model="publicationMode" :disabled="busy || confirmOpen || form.archived">
                <option value="publish">뉴스에만 게시</option>
                <option value="publish-and-send" :disabled="sendingUnavailable">뉴스에 게시하고 구독자에게도 발송</option>
                <option value="send-only" :disabled="sendingUnavailable || form.status === 'PUBLISHED'">구독자에게만 발송</option>
              </select>
            </label>
            <label v-if="publicationMode !== 'publish' && availableAudiences.length">
              <span id="newsletter-audience-label">발송 대상</span>
              <select v-model="audienceLanguage" aria-labelledby="newsletter-audience-label" :disabled="busy || confirmOpen || form.archived">
                <option v-for="target in availableAudiences" :key="target" :value="target">{{ audienceLabels[target] }}</option>
              </select>
            </label>
            <button type="button" class="publication-button" :disabled="publicationDisabled" @click="executePublication">{{ publicationLabel }}</button>
          </div>
          <p v-if="sentAudiences.length">발송 등록됨 · {{ sentAudiences.map(target => audienceLabels[target]).join(' · ') }}</p>
          <p>게시·발송에는 English 또는 Deutsch 중 한 언어의 제목과 본문(또는 PDF)이 필요합니다. 발송 등록 완료 후 메일별 진행 상황은 ‘발송 기록’에서 확인하세요.</p>
        </section>
      </form>
      <NewsletterPreview :form="form" :language="language" />
      </div>
      <section class="saved-news">
        <h2 ref="savedHeading" tabindex="-1">저장한 글</h2>
        <p class="list-help">서버에 저장된 뉴스레터 글 목록입니다. ‘초안’은 사이트에 공개되지 않으며, ‘게시’는 Media → News에 공개됩니다. 작성 중인 내용과 사진 변경은 저장해야 반영됩니다. 발송 기록이 있는 글은 News 목록에서 삭제하고 보관합니다. 발송 기록과 공개 발송 메일의 웹 보기 주소는 유지됩니다.</p>
        <label>검색<input v-model="search" placeholder="제목 검색"></label>
        <div class="table-scroll"><table><thead><tr><th>날짜</th><th>제목</th><th>상태</th><th>작업</th></tr></thead><tbody>
          <tr v-for="item in filteredNews" :key="item.id"><td>{{ item.date }}</td><td>{{ item.title }}<span v-if="item.pdfUrlEn || item.pdfUrlDe" class="pdf-tag">PDF</span></td><td><span class="item-status" :class="{ published: item.status === 'PUBLISHED' && !item.archived }">{{ item.archived ? '보관' : item.status === 'DRAFT' ? (mailingFor(item.id) ? '미게시' : '초안') : '게시' }}{{ mailingFor(item.id) ? ' · 발송 등록됨' : '' }}</span></td><td><button :disabled="busy || confirmOpen" @click="openSavedItem(item)">수정</button> <button :disabled="busy || confirmOpen || item.archived" @click="ask(mailingFor(item.id) ? '이 글을 보관할까요? 발송 기록은 유지됩니다.' : '이 글을 서버에서 삭제할까요? 삭제한 초안은 새로고침해도 다시 나타나지 않습니다.', () => deleteItem(item))">{{ item.archived ? '보관됨' : mailingFor(item.id) ? (item.status === 'PUBLISHED' ? '목록에서 삭제' : '보관') : '삭제' }}</button></td></tr>
          <tr v-if="!filteredNews.length"><td colspan="4">저장된 뉴스레터 글이 없습니다.</td></tr>
        </tbody></table></div>
      </section>
    </section>

    <section v-if="section === 'subscribers'">
      <div class="row"><h2>구독자</h2><button :disabled="busy" @click="run(refresh)">새로고침</button></div>
      <div class="verification-help"><h3>구독 등록 안내</h3><p>News에서 이메일 입력 + 수신 동의 → 바로 ‘구독 중’으로 등록 → 환영 메일 발송. 별도의 이메일 확인은 필요하지 않습니다.</p><p>환영 메일과 뉴스레터의 구독 해지 링크로 언제든 해지할 수 있습니다. 이전 방식의 인증 대기 주소는 기존 확인 링크를 이용하거나 News에서 다시 신청하면 됩니다.</p></div>
      <p>전체 신청자 {{ subscribers.length }}명 · 구독 중 {{ subscribers.filter(s => s.status === 'ACTIVE').length }}명 · 영어 {{ activeCount('en') }}명 · 독일어 {{ activeCount('de') }}명</p>
      <p v-if="settings.signupCounts">서버 시작 이후 가입 처리 · 등록 {{ settings.signupCounts.registered }}건 · 중복 또는 발송 제외 {{ settings.signupCounts.duplicate }}건 · 요청 제한 {{ settings.signupCounts.limited }}건 · 봇 검증 실패 {{ settings.signupCounts.rejected }}건 · 검증 서비스 오류 {{ settings.signupCounts.verificationUnavailable }}건</p>
      <p v-if="settings.signupVerification === 'INCOMPLETE'" role="alert">Turnstile 키 설정이 불완전해 신규 가입이 중지되었습니다.</p>
      <p v-else-if="settings.signupVerification === 'DISABLED'">가입 폼 봇 검증이 비활성화되어 있습니다.</p>
      <div class="row"><input v-model="subscriberSearch" type="search" placeholder="이메일 검색" aria-label="구독자 검색"><select v-model="subscriberLanguage" aria-label="수신 언어"><option value="">모든 언어</option><option value="en">English</option><option value="de">Deutsch</option></select><select v-model="subscriberStatus" aria-label="구독 상태"><option value="">모든 상태</option><option v-for="status in ['ACTIVE', 'PENDING', 'UNSUBSCRIBED', 'EXCLUDED']" :key="status" :value="status">{{ subscriberStatusLabel(status) }}</option></select></div>
      <p>검색 결과 {{ filteredSubscribers.length }}명</p>
      <div class="table-scroll"><table>
        <thead><tr><th>이메일</th><th>언어</th><th>상태</th><th>신청일</th><th>작업</th></tr></thead>
        <tbody>
          <tr v-for="subscriber in filteredSubscribers" :key="subscriber.id">
            <td>{{ subscriber.email }}</td>
            <td>{{ subscriber.language === 'de' ? 'Deutsch' : 'English' }}</td>
            <td>{{ subscriberStatusLabel(subscriber.status) }}</td>
            <td>{{ subscriberDate(subscriber.createdAt) }}</td>
            <td><div class="subscriber-actions">
              <button v-if="subscriber.status === 'EXCLUDED'" :disabled="busy" @click="restoreSubscriber(subscriber)">발송 제외 취소</button>
              <button v-else :disabled="busy" @click="excludeSubscriber(subscriber)">발송 제외</button>
            </div></td>
          </tr>
          <tr v-if="!filteredSubscribers.length"><td colspan="5">조건에 맞는 구독자가 없습니다.</td></tr>
        </tbody>
      </table></div>
    </section>

    <section v-if="section === 'history'">
      <div class="row"><h2>발송 기록</h2><button :disabled="busy" @click="run(refreshHistory)">새로고침</button></div><p>‘SMTP 접수’는 메일 서버의 접수 상태입니다. 실제 받은편지함 도착을 뜻하지 않습니다.</p>
      <p v-if="settings.available" class="list-help">발송 한도 분당 {{ settings.perMinute }}건 · 하루 {{ settings.dailyLimit }}건</p>
      <p v-if="settings.available && settings.dailyUsage" class="list-help">
        오늘 발송 시도 {{ settings.dailyUsage.used }}건 · 남은 시도 {{ settings.dailyUsage.remaining }}건 · {{ quotaReset(settings.dailyUsage.resetsAt) }} 초기화 (한국 시간)
      </p>
      <div class="table-scroll"><table><thead><tr><th>제목</th><th>발송 방식</th><th>발송 대상</th><th>인원</th><th>기록</th></tr></thead><tbody><tr v-for="mailing in mailings" :key="mailing.id"><td>{{ mailingTitle(mailing) }}</td><td>{{ mailing.publishToNews === false ? '구독자에게만 발송' : '뉴스 게시 및 발송' }}</td><td>{{ audienceLabels[mailing.audienceLanguage || 'all'] }}</td><td>{{ mailing.totalCount }}</td><td><button :disabled="busy" @click="run(async () => { selectedMailing = mailing; deliveryRows = await service.deliveries(mailing.id) })">결과 보기</button></td></tr></tbody></table></div>
      <template v-if="selectedMailing"><h3>{{ mailingTitle(selectedMailing) }}</h3><p v-for="(count, state) in deliveryCounts" :key="state">{{ statusLabel(state) }}: {{ count }}</p>
        <div class="table-scroll"><table><thead><tr><th>이메일</th><th>언어</th><th>상태</th><th>오류</th><th>작업</th></tr></thead><tbody><tr v-for="delivery in deliveryRows" :key="delivery.id"><td>{{ delivery.email }}</td><td>{{ delivery.language }}</td><td>{{ statusLabel(delivery.status) }}</td><td>{{ delivery.errorCode }}</td><td><button v-if="delivery.status === 'FAILED'" :disabled="busy" @click="ask('명확히 실패한 메일을 다시 보낼까요?', () => run(async () => { await service.retry(delivery.id); await refreshHistory() }, '재시도를 등록했습니다.'))">재시도</button><span v-if="delivery.status === 'UNKNOWN'">SMTP 기록 수동 확인 필요</span></td></tr></tbody></table></div>
      </template>
    </section>
    <div v-if="previewOpen" class="overlay" @click.self="previewOpen = false"><section class="dialog" role="dialog" aria-modal="true" aria-label="뉴스레터 미리보기"><div class="row"><h3>{{ language.toUpperCase() }} 미리보기</h3><button @click="previewOpen = false">닫기</button></div><h4>{{ previewData.title }}</h4><iframe title="전체 메일 콘텐츠 미리보기" sandbox="" :srcdoc="previewData.html"></iframe><p>구독 해지는 비활성 예시입니다. 실제 발송 시 수신자별 링크가 적용됩니다.</p></section></div>
    <ConfirmDialog :is-visible="confirmOpen" title="확인" :message="confirmMessage" confirm-text="확인" cancel-text="취소" @confirm="confirmAction" @cancel="confirmOpen = false" />
  </div>
</template>
<script setup>
import { ref, computed, onMounted } from 'vue'
import { newsletterService as service } from '../../services/newsletterService'
import NewsletterFields from './common/NewsletterFields.vue'
import NewsletterPreview from './common/NewsletterPreview.vue'
import ConfirmDialog from '../common/ConfirmDialog.vue'
import { completeNewsLanguages, hasNewsText } from '../../utils/newsLanguage'
const configurationIssueLabels = {
  NEWSLETTER_DISABLED: '뉴스레터 활성화 설정이 꺼져 있습니다. (NEWSLETTER_ENABLED)',
  SMTP_HOST_MISSING: 'SMTP 서버 주소를 설정하세요. (SMTP_HOST)',
  TOKEN_KEY_MISSING: '구독 해지 링크용 토큰 키를 설정하세요. (NEWSLETTER_TOKEN_KEY)',
  TOKEN_KEY_TOO_SHORT: '토큰 키는 최소 32자여야 합니다. 기존 키를 변경하면 발급된 링크가 무효화됩니다.',
  FROM_MISSING: '발신 주소를 설정하세요. (NEWSLETTER_FROM)',
  REPLY_TO_MISSING: '회신 주소를 설정하세요. (NEWSLETTER_REPLY_TO)',
  OPERATOR_MISSING: '메일 하단에 표시할 운영자 정보를 설정하세요. (NEWSLETTER_OPERATOR)',
  PUBLIC_URL_INVALID: '유효한 HTTPS 사이트 주소를 설정하세요. 로컬 개발에서는 localhost를 사용할 수 있습니다. (NEWSLETTER_PUBLIC_URL)',
  PER_MINUTE_INVALID: '분당 발송 한도는 0보다 커야 합니다. (NEWSLETTER_PER_MINUTE)',
  DAILY_LIMIT_INVALID: '하루 발송 한도는 0보다 커야 합니다. (NEWSLETTER_DAILY_LIMIT)'
}
const configurationIssueLabel = issue => configurationIssueLabels[issue] || issue
const uploading = ref(false)
const uploadingPdf = ref(false)
const props = defineProps({
  initialNewsId: { type: Number, default: null },
  initialSection: { type: String, default: 'news' }
})
const tabs = [{ key: 'news', label: '작성' }, { key: 'subscribers', label: '구독자' }, { key: 'history', label: '발송 기록' }]
const section = ref(props.initialSection), language = ref('en'), items = ref([]), settings = ref({}), subscribers = ref([]), mailings = ref([])
const search = ref(''), subscriberSearch = ref(''), subscriberLanguage = ref(''), subscriberStatus = ref(''), busy = ref(false), message = ref(''), testEmail = ref('')
const busyLabel = ref('불러오는 중…'), operationState = ref('idle'), publishedId = ref(null)
const savedFeedback = ref(false)
const selectedMailing = ref(null), deliveryRows = ref([]), previewOpen = ref(false), previewData = ref({}), confirmOpen = ref(false), confirmMessage = ref('')
let pendingAction = null
function empty() { const today = new Date(); const date = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-'); return { title: '', titleDe: '', bodyEn: '', bodyDe: '', pdfUrlEn: '', pdfUrlDe: '', pdfFilenameEn: '', pdfFilenameDe: '', date, displayOrder: 0, imageUrls: [], videoUrls: [], eventWhenEn: '', eventWhenDe: '', eventLocationEn: '', eventLocationDe: '', ctaLabelEn: '', ctaLabelDe: '', ctaUrl: '' } }
const form = ref(empty())
const editorHeading = ref(null), savedHeading = ref(null)
const publicationMode = ref('publish')
const audienceLabels = { all: '전체 구독자', en: '영어 구독자만', de: '독일어 구독자만' }
const requestedAudience = ref('all')
const sentAudiences = computed(() => mailings.value.filter(mailing => mailing.newsId === form.value.id)
  .map(mailing => mailing.audienceLanguage || 'all'))
const availableAudiences = computed(() => {
  if (!sentAudiences.value.length) return ['all', 'en', 'de']
  if (sentAudiences.value.includes('all')) return []
  return ['en', 'de'].filter(target => !sentAudiences.value.includes(target))
})
const audienceLanguage = computed({
  get: () => availableAudiences.value.includes(requestedAudience.value) ? requestedAudience.value : availableAudiences.value[0],
  set: target => { requestedAudience.value = target }
})
const publicationLabel = computed(() => ({
  publish: '게시하기',
  'publish-and-send': '게시하고 발송하기',
  'send-only': '발송하기'
})[publicationMode.value])
const sendingUnavailable = computed(() => !settings.value.available || settings.value.paused || !availableAudiences.value.length)
const publicationDisabled = computed(() => busy.value || confirmOpen.value || form.value.archived ||
  (publicationMode.value !== 'publish' && sendingUnavailable.value) ||
  (publicationMode.value === 'send-only' && form.value.status === 'PUBLISHED'))
const filteredNews = computed(() => items.value.filter(item => `${item.title} ${item.titleDe || ''}`.toLowerCase().includes(search.value.toLowerCase())))
const filteredSubscribers = computed(() => subscribers.value.filter(s => s.email.includes(subscriberSearch.value.toLowerCase()) && (!subscriberLanguage.value || s.language === subscriberLanguage.value) && (!subscriberStatus.value || s.status === subscriberStatus.value)))
const activeCount = lang => subscribers.value.filter(s => s.status === 'ACTIVE' && s.language === lang).length
const subscriberStatusLabel = status => ({ PENDING: '이전 인증 대기', ACTIVE: '구독 중', UNSUBSCRIBED: '구독 해지', EXCLUDED: '발송 제외' }[status] || status)
const subscriberDate = value => value ? new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—'
const quotaReset = value => new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit'
}).format(new Date(value))
const isPersonalGmail = subscriber => subscriber.email.toLowerCase().endsWith('@gmail.com')
const deliveryCounts = computed(() => {
  const m = selectedMailing.value
  const counts = { ACCEPTED: m?.acceptedCount || 0, FAILED: m?.failedCount || 0, UNKNOWN: m?.unknownCount || 0, SKIPPED: m?.skippedCount || 0, WAITING: 0, SENDING: 0 }
  deliveryRows.value.forEach(d => { counts[d.status] = (counts[d.status] || 0) + 1 }); return counts
})
const statusLabel = state => ({ ACCEPTED: 'SMTP 접수', WAITING: '대기', SENDING: '발송 중', FAILED: '실패', UNKNOWN: '확인 필요', SKIPPED: '발송 제외' }[state] || state)
const mailingFor = id => mailings.value.find(m => m.newsId === id)
const mailingTitle = mailing => mailing.audienceLanguage === 'de' ? mailing.titleDe : mailing.titleEn
function resetPublication() {
  language.value = 'en'
  publicationMode.value = 'publish'
  requestedAudience.value = 'all'
}
function reset() {
  form.value = empty()
  resetPublication()
}
function edit(item) {
  form.value = JSON.parse(JSON.stringify({ ...empty(), ...item, pdfUrlEn: item.pdfUrlEn || '', pdfUrlDe: item.pdfUrlDe || '', pdfFilenameEn: item.pdfFilenameEn || '', pdfFilenameDe: item.pdfFilenameDe || '', imageUrls: item.imageUrls || [], videoUrls: item.videoUrls || [] }))
  resetPublication()
}
function openSavedItem(item) {
  edit(item)
  editorHeading.value?.focus()
}
async function refresh() {
  const results = await Promise.all([service.news(), service.settings(), service.subscribers(), service.mailings()])
  ;[items.value, settings.value, subscribers.value, mailings.value] = results
  if (!testEmail.value) testEmail.value = settings.value.testRecipients?.[0] || ''
}
async function refreshHistory() { await refresh(); if (selectedMailing.value) { selectedMailing.value = mailings.value.find(m => m.id === selectedMailing.value.id); deliveryRows.value = await service.deliveries(selectedMailing.value.id) } }
async function refreshNews() { items.value = await service.news() }
async function run(action, success = '', pending = '처리 중…') {
  if (busy.value) return
  busy.value = true; message.value = ''; busyLabel.value = pending; operationState.value = 'pending'; publishedId.value = null
  savedFeedback.value = false
  try { await action(); message.value = success; operationState.value = 'success' }
  catch (error) { message.value = error.response?.data?.error?.message || error.message || '처리하지 못했습니다.'; operationState.value = 'error' }
  finally { busy.value = false }
}
async function save() {
  if (!form.value.date) throw new Error('날짜를 입력하세요.')
  if (!form.value.title?.trim() && !form.value.titleDe?.trim()) throw new Error('영어 또는 독일어 제목을 입력하세요.')
  form.value = await service.save({ ...form.value, videoUrls: form.value.videoUrls.filter(Boolean) })
  const savedItem = JSON.parse(JSON.stringify(form.value))
  items.value = items.value.some(item => item.id === savedItem.id)
    ? items.value.map(item => item.id === savedItem.id ? savedItem : item)
    : [...items.value, savedItem]
}
function validatePublication() {
  if (completeNewsLanguages(form.value).length) return
  if (form.value.title?.trim() || hasNewsText(form.value.bodyEn) || form.value.pdfUrlEn?.trim()) language.value = 'en'
  else if (form.value.titleDe?.trim() || hasNewsText(form.value.bodyDe) || form.value.pdfUrlDe?.trim()) language.value = 'de'
  throw new Error('English 또는 Deutsch 중 한 언어의 제목과 본문(또는 PDF)을 함께 입력하세요. 다른 언어는 비워 두어도 됩니다. 작성 내용은 그대로 유지됩니다.')
}
function publishNews() {
  run(async () => {
    validatePublication()
    await save()
    busyLabel.value = 'News에 게시 중…'
    form.value = await service.publish(form.value.id)
    publishedId.value = form.value.id
    busyLabel.value = '서버 게시 상태 확인 중…'
    await refreshNews()
    if (!items.value.some(item => item.id === form.value.id && item.status === 'PUBLISHED')) throw new Error('서버의 게시 상태를 확인하지 못했습니다. 목록을 새로고침하세요.')
  }, 'News에 게시했습니다. 아래 링크에서 실제 게시글을 확인하세요.', '게시할 내용 확인 중…')
}
function deleteItem(item) {
  run(async () => {
    savedFeedback.value = true
    await service.remove(item.id)
    busyLabel.value = '서버에서 삭제 결과 확인 중…'
    await refreshNews()
    const remaining = items.value.find(news => news.id === item.id)
    if (remaining && !remaining.archived) throw new Error('서버에 글이 남아 있어 삭제를 완료하지 못했습니다. 다시 시도하세요.')
    if (form.value.id === item.id) reset()
  }, mailingFor(item.id) ? (item.status === 'PUBLISHED' ? 'News 목록에서 삭제하고 보관했습니다. 발송 기록과 메일의 웹 보기 주소는 유지됩니다.' : '글을 보관했습니다. 발송 기록은 유지됩니다.') : '서버에서 글을 삭제했습니다.', '글 삭제·보관 중…')
}
function upload(event) {
  const files = [...event.target.files]
  if (files.length) run(async () => {
    uploading.value = true
    try {
      if (form.value.imageUrls.length + files.length > 50) throw new Error('사진은 최대 50장까지 추가할 수 있습니다.')
      const urls = await service.upload(files)
      form.value.imageUrls.push(...urls)
    }
    finally { uploading.value = false; event.target.value = '' }
  }, '사진을 추가했습니다. 저장을 누르면 글에 반영됩니다.')
}
function uploadPdf({ event, language: targetLang }) {
  const file = event.target.files?.[0]
  if (!file) return
  run(async () => {
    uploadingPdf.value = true
    try {
      const uploaded = await service.uploadPdf(file)
      const fallbackTitle = (uploaded.filename || file.name || '').replace(/\.pdf$/i, '').trim()
      if (targetLang === 'de') {
        form.value.pdfUrlDe = uploaded.url
        form.value.pdfFilenameDe = uploaded.filename
        if (!form.value.titleDe?.trim() && fallbackTitle) form.value.titleDe = fallbackTitle
      } else {
        form.value.pdfUrlEn = uploaded.url
        form.value.pdfFilenameEn = uploaded.filename
        if (!form.value.title?.trim() && fallbackTitle) form.value.title = fallbackTitle
      }
    } finally {
      uploadingPdf.value = false
      event.target.value = ''
    }
  }, 'PDF를 업로드했습니다. 저장을 누르면 글에 반영됩니다.', 'PDF 업로드 중…')
}
function preview() { run(async () => { previewData.value = await service.previewDraft(form.value, language.value); previewOpen.value = true }) }
function ask(text, action) { confirmMessage.value = text; pendingAction = action; confirmOpen.value = true }
function excludeSubscriber(subscriber) {
  const target = isPersonalGmail(subscriber) ? '이 Gmail 받은편지함을' : '이 주소를'
  ask(`${target} 발송 대상에서 제외할까요?`, () => run(async () => {
    await service.exclude(subscriber.id)
    await refresh()
  }, '발송 대상에서 제외했습니다.'))
}
function restoreSubscriber(subscriber) {
  const status = subscriberStatusLabel(subscriber.restoreStatus || 'UNSUBSCRIBED')
  const text = isPersonalGmail(subscriber)
    ? `이 Gmail 받은편지함의 발송 제외를 취소할까요? 이 주소는 ‘${status}’ 상태가 되며 같은 받은편지함의 다른 주소도 각자의 이전 상태로 돌아갑니다.`
    : `발송 제외를 취소할까요? 취소 후 상태는 ‘${status}’입니다.`
  ask(text, () => run(async () => {
    await service.restore(subscriber.id)
    subscribers.value = await service.subscribers()
  }, '발송 제외를 취소했습니다.'))
}
function confirmAction() { confirmOpen.value = false; const action = pendingAction; pendingAction = null; action?.() }
function executePublication() {
  if (publicationDisabled.value) return
  if (publicationMode.value === 'publish') publishNews()
  else prepareSend(publicationMode.value === 'publish-and-send')
}
function prepareSend(publishToNews) {
  const target = audienceLanguage.value
  run(async () => {
    if (target !== 'all' && !completeNewsLanguages(form.value).includes(target)) {
      language.value = target
      throw new Error('선택한 언어의 제목과 본문(또는 PDF)을 함께 입력하세요.')
    }
    validatePublication()
    await save()
    const { id, version } = form.value
    busyLabel.value = '발송 대상 확인 중…'
    const audience = await service.audience(id, target)
    if (target !== 'all' && !audience.total) throw new Error('선택한 언어에 발송할 구독자가 없습니다.')
    const scope = publishToNews ? 'News에 게시하고' : 'News에 게시하지 않고'
    const recipients = target === 'all' ? `영어 ${audience.en}명, 독일어 ${audience.de}명`
      : `${target === 'en' ? '영어' : '독일어'} 구독자 ${audience.total}명`
    const result = publishToNews ? 'News에 게시하고 발송 대기열에 등록했습니다.' : '구독자 발송 대기열에 등록했습니다.'
    ask(`${scope} ${recipients}에게 발송할까요? 대상은 총 ${audience.total}명입니다. 발송 등록 후에는 수정한 내용이 이메일에 반영되지 않습니다.`, () => run(async () => {
      await service.send(id, version, publishToNews, audience, target)
      busyLabel.value = '발송 등록 결과 확인 중…'
      const [, history] = await Promise.all([refreshNews(), service.mailings()])
      mailings.value = history
      const saved = items.value.find(item => item.id === id)
      const mailing = history.find(round => round.newsId === id && (round.audienceLanguage || 'all') === target)
      if (saved) form.value = saved
      if (!saved || saved.status !== (publishToNews ? 'PUBLISHED' : 'DRAFT') ||
        !mailing || (mailing.publishToNews !== false) !== publishToNews) {
        throw new Error('게시·발송 등록 상태를 확인하지 못했습니다. 발송 기록을 새로고침하세요.')
      }
      if (publishToNews) publishedId.value = id
    }, `${result} 메일별 전송 결과는 발송 기록에서 확인하세요.`, '구독자 발송 등록 중…'))
  }, '', '발송할 내용 저장 중…')
}
onMounted(() => run(async () => {
  await refresh()
  if (props.initialNewsId != null) {
    const item = items.value.find(n => n.id === props.initialNewsId)
    if (!item) throw new Error('뉴스레터를 찾을 수 없습니다. 목록을 새로고침하세요.')
    edit(item)
  }
}))
</script>
<style scoped>
.newsletter-admin { color: var(--admin-ink); }
.newsletter-nav, .workspace-heading, .workspace-actions, .row, .subscriber-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: .65rem;
}
.newsletter-nav { margin-bottom: 1rem; padding: .45rem; border: 1px solid var(--admin-line); border-radius: .75rem; background: var(--admin-surface); }
.newsletter-nav button { border-color: transparent; }
.newsletter-nav button.active { background: var(--admin-tint); color: var(--admin-ink); font-weight: 700; }
.workspace-heading { justify-content: space-between; margin: 1.25rem 0 .75rem; }
.workspace-heading h2, .saved-news h2 { margin: 0; font-size: 1.25rem; }
.row { margin: .8rem 0; }
button, input:not([type=file]), select {
  min-height: 2.5rem;
  max-width: 100%;
  padding: .5rem .7rem;
  box-sizing: border-box;
  border: 1px solid var(--admin-line);
  border-radius: .4rem;
  background: var(--admin-surface);
  color: var(--admin-ink);
  font: inherit;
}
button { cursor: pointer; }
button:hover:enabled { background: var(--admin-tint); }
button:disabled { opacity: .55; cursor: default; }
label { display: block; margin: .75rem 0; }
label > input, label > select { display: block; margin-top: .35rem; }
.compose-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, .9fr);
  gap: clamp(1rem, 2vw, 1.75rem);
  align-items: start;
}
.compose-layout > :last-child { position: sticky; top: 1rem; }
.compose, .saved-news { min-width: 0; padding: clamp(.85rem, 2vw, 1.25rem); border: 1px solid var(--admin-line); border-radius: .75rem; background: var(--admin-surface); }
.compose-fields { margin: 0; padding: 0; border: 0; min-width: 0; }
.saved-news { margin-top: 1.25rem; }
.list-help { color: var(--admin-muted); line-height: 1.6; font-size: .9rem; }
.action-group {
  margin-top: 1rem;
  padding: .9rem;
  border: 1px solid var(--admin-line);
  border-radius: .55rem;
  background: var(--admin-canvas);
}
.action-group h3 { margin: 0 0 .5rem; font-size: 1rem; }
.action-group p { margin: .6rem 0 0; font-size: .85rem; line-height: 1.6; color: var(--admin-muted); }
.action-group .row { margin: .65rem 0 0; align-items: end; }
.action-group label { margin: 0; flex: 1; min-width: 0; }
.action-group select { width: 100%; }
.publish-group { border-color: #91aec6; background: var(--admin-tint); }
.publication-button { background: var(--admin-accent); border-color: var(--admin-accent); color: white; font-weight: 700; }
.publication-button:hover:enabled { background: var(--admin-ink); }
.verification-help, .notice { padding: .85rem 1rem; border-radius: .55rem; background: var(--admin-tint); }
.notice.warning { background: #fff1d9; }
.notice summary { cursor: pointer; font-weight: 650; }
.configuration-issues { padding-inline-start: 1.25rem; }
.verification-help h3 { margin-top: 0; }
.verification-help p { line-height: 1.7; }
.item-status { display: inline-block; padding: .25rem .55rem; border-radius: 1rem; background: var(--admin-tint); font-weight: 600; }
.item-status.published { background: #e2f3eb; color: #225c43; }
.pdf-tag { display: inline-block; margin-inline-start: .4rem; padding: .1rem .4rem; border-radius: .25rem; background: #943c31; color: #fff; font-size: .72rem; font-weight: 700; vertical-align: middle; }
.table-scroll { overflow-x: auto; background: var(--admin-surface); border-radius: .55rem; }
table { border-collapse: collapse; min-width: 34rem; width: 100%; font-size: .9rem; }
th, td { text-align: left; padding: .7rem; border-bottom: 1px solid var(--admin-line); overflow-wrap: anywhere; }
th { background: var(--admin-tint); }
.operation-feedback {
  position: fixed;
  right: 1.25rem;
  bottom: 1.25rem;
  z-index: 3000;
  width: min(28rem, calc(100vw - 2.5rem));
  box-sizing: border-box;
  padding: 1rem 1.25rem;
  background: var(--admin-surface);
  border: 2px solid var(--admin-accent);
  border-radius: .65rem;
  box-shadow: 0 6px 28px #10263b30;
}
.operation-feedback strong { display: block; }
.operation-feedback.saved-feedback { top: 6rem; bottom: auto; }
.operation-feedback p { margin: .5rem 0; line-height: 1.6; white-space: pre-line; }
.operation-feedback progress { display: block; width: 100%; height: .6rem; margin-top: .75rem; accent-color: var(--admin-accent); }
.operation-feedback.success { border-color: #287552; }
.operation-feedback.error { border-color: #b42318; }
.operation-feedback.error strong { color: #b42318; }
.operation-feedback a { display: inline-block; margin-right: 1rem; color: #287552; text-decoration: underline; }
.overlay { position: fixed; inset: 0; background: #0008; z-index: 1000; display: grid; place-items: center; padding: 1rem; }
.dialog { background: white; padding: 1.5rem; max-width: 700px; width: 100%; max-height: 90vh; overflow: auto; box-sizing: border-box; }
iframe { width: 100%; height: 55vh; border: 1px solid var(--admin-line); }
@media (max-width: 1050px) {
  .compose-layout { grid-template-columns: minmax(0, 1fr); }
  .compose-layout > :last-child { position: static; }
}
@media (max-width: 600px) {
  .newsletter-nav { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .action-group label, .publication-actions > button { flex-basis: 100%; }
}
</style>
