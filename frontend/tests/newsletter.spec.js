import { test, expect, emptyApiResponse } from './support/fixtures'

async function openNewsMenu(page) {
  const menu = page.locator('.hamburger-button')
  if (await menu.isVisible()) await menu.click()
  await page.locator('.navbar a[href="/news"]:visible').click()
}

const news = { id: 42, date: '2026-10-07', title: 'English announcement', titleDe: 'Deutsche Neuigkeiten', bodyEn: '<p>Hello <strong>friends</strong></p>', bodyDe: '<p>Hallo <strong>Freunde</strong></p>', description: 'Legacy description', imageUrls: [], videoUrls: ['https://example.com/video'], status: 'DRAFT', source: 'NEWSLETTER', version: 0, displayOrder: 0 }
async function mocks(page, { available = true, admin = false, sent = false, audience = { total: 2, en: 1, de: 1 } } = {}) {
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('twiiiins-cookie-preferences', JSON.stringify({ version: 1, media: false, savedAt: Date.now() })) })
  let saved = { ...news }, posted = [], deleted = false
  const mailings = sent ? [{ id: 1, newsId: 42, titleEn: news.title, totalCount: 2 }] : []
  let manualNews = [{ id: 7, date: '2026-10-07', title: 'Regular News', description: 'Regular description', imageUrls: [], source: 'NEWS', status: 'PUBLISHED', version: 0 }]
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    if (request.method() === 'POST') posted.push({ path, data: request.headers()['content-type']?.includes('multipart/form-data') ? null : request.postDataJSON() })
    let data
    if (['/api/newsletter/subscribe', '/api/newsletter/confirm', '/api/newsletter/unsubscribe'].includes(path) && request.method() === 'POST') data = 'Accepted'
    if (path === '/api/admin/newsletter/preview') { const draft = request.postDataJSON(); const pdfUrl = draft.language === 'de' ? (draft.pdfUrlDe || draft.pdfUrlEn || '') : (draft.pdfUrlEn || draft.pdfUrlDe || ''); const pdfFilename = draft.language === 'de' ? (draft.pdfFilenameDe || draft.pdfFilenameEn || '') : (draft.pdfFilenameEn || draft.pdfFilenameDe || ''); data = { title: draft.language === 'de' ? (draft.titleDe || draft.title) : (draft.title || draft.titleDe), html: `<html><body><h1>${draft.language === 'de' ? (draft.titleDe || draft.title) : (draft.title || draft.titleDe)}</h1>${pdfUrl ? `<a href="${pdfUrl}">Open / Download PDF</a>` : ''}</body></html>`, pdfUrl, pdfFilename } }
    if (path === '/api/admin/newsletter/images') data = ['/uploads/test-newsletter.png']
    if (path === '/api/admin/newsletter/pdf') data = { url: '/uploads/file/dec-2026.pdf', filename: 'TWIIIINS-Dec-2026.pdf', size: 1024 }
    if (path === '/api/newsletter/status') data = { available }
    if (path === '/api/auth/me') {
      if (!admin) return route.fulfill({ status: 401, json: { success: false } })
      data = { username: 'test-admin' }
    }
    if (path === '/api/media/news') {
      if (request.method() === 'POST') { const item = { ...request.postDataJSON(), id: 8, source: 'NEWS', status: 'PUBLISHED', version: 0 }; manualNews.push(item); data = item }
      else data = [...manualNews, ...(deleted || saved.archived ? [] : [{ ...saved, status: 'PUBLISHED' }])]
    }
    if (path === '/api/media/news/7' && request.method() === 'PUT') {
      manualNews[0] = { ...manualNews[0], ...request.postDataJSON(), version: manualNews[0].version + 1 }
      data = manualNews[0]
    }
    if (path === '/api/admin/news') {
      if (request.method() === 'POST') { saved = { ...saved, ...request.postDataJSON(), id: 42 }; deleted = false }
      data = request.method() === 'GET' ? (deleted ? [] : [saved]) : saved
    }
    if (path === '/api/admin/news/42' && request.method() === 'PUT') { saved = { ...saved, ...request.postDataJSON(), version: saved.version + 1 }; data = saved }
    if (path === '/api/admin/news/42' && request.method() === 'DELETE') {
      if (mailings.length) saved.archived = true
      else deleted = true
      data = 'Deleted or archived'
    }
    if (path === '/api/media/news/42') data = { ...saved, status: 'PUBLISHED' }
    if (path === '/api/admin/news/42/preview') data = { title: saved.title, html: saved.bodyEn }
    if (path === '/api/admin/news/42/publish') { saved.status = 'PUBLISHED'; data = saved }
    if (path === '/api/admin/news/42/send') {
      const { publishToNews = true, audienceLanguage = 'all', expectedAudience } = request.postDataJSON()
      if (publishToNews) saved.status = 'PUBLISHED'
      data = { id: mailings.length + 1, newsId: 42, titleEn: saved.title, titleDe: saved.titleDe,
        totalCount: expectedAudience.total, publishToNews, audienceLanguage }
      mailings.push(data)
    }
    if (path === '/api/admin/newsletter/mailings') data = mailings
    if (path === '/api/admin/newsletter/mailings/1/deliveries') data = []
    if (path === '/api/admin/newsletter/settings') data = { available, paused: false, perMinute: 10, dailyLimit: 300, dailyUsage: { used: 7, remaining: 293, resetsAt: '2026-11-16T00:00:00Z' }, testRecipients: ['admin@example.com'] }
    if (path === '/api/admin/newsletter/audience') {
      const target = new URL(request.url()).searchParams.get('audienceLanguage')
      data = target === 'en' || target === 'de'
        ? { total: audience[target], en: target === 'en' ? audience.en : 0, de: target === 'de' ? audience.de : 0 }
        : audience
    }
    if (path === '/api/admin/newsletter/subscribers') data = [
      { id: 1, email: 'one@example.com', language: 'en', status: 'ACTIVE', createdAt: '2026-10-07T03:00:00Z' },
      { id: 2, email: 'two@example.com', language: 'de', status: 'ACTIVE', createdAt: '2026-10-07T03:00:00Z' },
      { id: 3, email: 'pending@example.com', language: 'de', status: 'PENDING', createdAt: '2026-10-07T03:00:00Z' },
      { id: 4, email: 'excluded@example.com', language: 'en', status: 'EXCLUDED', createdAt: '2026-10-07T03:00:00Z' }
    ]
    return route.fulfill({ json: { success: true, data: data === undefined ? emptyApiResponse(route.request()) : data } })
  })
  return posted
}

test('dashboard shows live subscriber, mailing and upcoming concert metrics', async ({ page }) => {
  await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window === window.top) localStorage.setItem('token', 'test-token') })
  await page.route('**/api/concerts', route => route.fulfill({ json: { success: true, data: [
    { id: 1, name: 'Later concert', date: '2099-06-12', isPast: false },
    { id: 2, name: 'Next concert', date: '2099-05-12', location: 'Vienna', isPast: false },
    { id: 3, name: 'Past concert', date: '2026-01-12', isPast: true },
    { id: 4, name: 'Past date still marked upcoming', date: '2020-01-12', isPast: false }
  ] } }))
  await page.route('**/api/admin/newsletter/mailings', route => route.fulfill({ json: { success: true, data: [
    { id: 8, titleEn: 'Latest mailing', createdAt: '2026-11-07T12:00:00Z', totalCount: 6, acceptedCount: 1, failedCount: 1 },
    { id: 9, titleEn: 'Older mailing', createdAt: '2026-11-06T12:00:00Z', totalCount: 5 }
  ] } }))
  await page.route('**/api/admin/newsletter/mailings/8/deliveries', route => route.fulfill({ json: { success: true, data: [
    { status: 'ACCEPTED' }, { status: 'WAITING' }, { status: 'UNKNOWN' }, { status: 'SKIPPED' }
  ] } }))
  await page.goto('/admin')
  const dashboard = page.locator('.dashboard')
  await expect(dashboard.getByRole('heading', { name: '대시보드' })).toBeVisible({ timeout: 15000 })
  await expect(dashboard).toContainText('영어 1명 · 독일어 1명')
  await expect(dashboard).toContainText('Latest mailing')
  await expect(dashboard).toContainText('SMTP 접수2건')
  await expect(dashboard).toContainText('실패·확인 필요2건')
  await expect(dashboard).toContainText('발송 제외1건')
  await expect(dashboard).toContainText('Next concert')
  await expect(dashboard).toContainText('예정 공연 2건')
  await dashboard.getByRole('button', { name: '발송 기록 보기' }).click()
  await expect(page.locator('.newsletter-admin').getByRole('heading', { name: '발송 기록' })).toBeVisible()
  await expect(page.locator('.newsletter-admin')).toContainText('오늘 발송 시도 7건 · 남은 시도 293건')
  await expect(page.locator('.newsletter-admin')).toContainText('오전 9:00 초기화 (한국 시간)')
})

test('newsletter photos upload without saving an incomplete draft and actions are separated', async ({ page }, testInfo) => {
  const posted = await mocks(page, { admin: true })
  await page.route('**/uploads/test-newsletter.png', route => route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfsUAAAAASUVORK5CYII=', 'base64') }))
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await admin.getByRole('button', { name: '영상 링크 추가', exact: true }).click()
  await admin.getByLabel('영상 링크 1', { exact: true }).fill('invalid-url')
  await admin.getByLabel('사진 추가').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('image') })
  await expect(admin.getByRole('status')).toContainText('사진을 추가했습니다')
  await expect(admin.getByLabel('영어 제목')).toHaveValue('')
  await expect(admin.getByLabel('영상 링크 1', { exact: true })).toHaveValue('invalid-url')
  const image = admin.locator('.photos img')
  await expect(image).toHaveAttribute('src', '/uploads/test-newsletter.png')
  await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0)
  expect(posted.some(p => p.path === '/api/admin/news')).toBe(false)
  const groups = admin.locator('.action-group')
  await expect(groups).toHaveCount(3)
  await expect(groups.nth(0).getByRole('button', { name: '저장', exact: true })).toBeVisible()
  await expect(groups.nth(1).getByRole('button', { name: 'EN 테스트 발송' })).toBeVisible()
  await expect(groups.nth(2).getByRole('button', { name: '게시하기' })).toBeVisible()
  await groups.nth(2).scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('newsletter-actions.png'), fullPage: true })
})

test('subscriber management explains immediate activation without a confirmation action', async ({ page }) => {
  await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await admin.getByRole('button', { name: '구독자', exact: true }).click()
  await expect(admin).toContainText('별도의 이메일 확인은 필요하지 않습니다')
  await expect(admin.getByRole('button', { name: '인증 메일 다시 보내기' })).toHaveCount(0)
})

test('Contact keeps its contact sections and News starts with the working signup form', async ({ page }, testInfo) => {
  const posted = await mocks(page)
  const contactRequests = []
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/media/contacts') contactRequests.push(request.url()) })
  await page.goto('/contact')
  const signup = page.locator('.newsletter-signup')
  await expect(signup).toHaveCount(0)
  const bookingBox = await page.locator('.booking-agency').boundingBox()
  const generalBox = await page.locator('.general-contact').boundingBox()
  expect(bookingBox.y + bookingBox.height).toBeLessThan(generalBox.y)
  await expect(page.locator('.booking-agency')).toContainText('Shaggy Schwarz')
  await expect(page.locator('.booking-agency a')).toHaveAttribute('href', 'mailto:mail@shaggyschwarz.de')
  await expect(page.locator('.general-contact > a')).toHaveAttribute('href', 'mailto:contact@twiiiins.com')
  await expect(page.locator('.contact-name')).toHaveCount(1)
  await expect(page.locator('.download-terms a')).toHaveAttribute('href', '/privacy#press-kit')
  await expect.poll(() => contactRequests.length).toBe(1)
  await page.goto('/news')
  await expect(signup.getByRole('heading', { name: 'STAY CONNECTED' })).toBeVisible()
  const signupBox = await signup.boundingBox()
  const firstStoryBox = await page.locator('.news-item').first().boundingBox()
  expect(signupBox.y + signupBox.height).toBeLessThan(firstStoryBox.y)
  await signup.getByLabel('Email address').fill('reader@example.com')
  await signup.getByLabel('Newsletter language').selectOption('de')
  await signup.getByRole('checkbox').check()
  await signup.getByRole('button', { name: 'Subscribe', exact: true }).click()
  await expect(signup.getByRole('status')).toContainText('Thank you for subscribing')
  expect(posted.find(p => p.path.endsWith('/subscribe')).data).toEqual({ email: 'reader@example.com', language: 'de', consent: true })
  await page.screenshot({ path: testInfo.outputPath('news-newsletter.png'), fullPage: true })
})

test('disabled SMTP keeps an editable form and blocks click and Enter submission', async ({ page }) => {
  const posted = await mocks(page, { available: false }); await page.goto('/news')
  await expect(page.locator('.newsletter-signup')).toContainText('Newsletter subscriptions are currently unavailable')
  const signup = page.locator('.newsletter-signup')
  await expect(signup.getByLabel('Email address')).toBeVisible()
  await signup.getByLabel('Email address').fill('reader@example.com')
  await signup.getByRole('checkbox').check()
  await expect(signup.getByRole('button', { name: 'Subscribe', exact: true })).toBeDisabled()
  await signup.getByLabel('Email address').press('Enter')
  await signup.locator('form').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  expect(posted.filter(p => p.path.endsWith('/subscribe'))).toHaveLength(0)
  await expect(signup.getByLabel('Email address')).toHaveValue('reader@example.com')
})

test('confirmation and unsubscribe only post after an explicit button click', async ({ page }) => {
  const posted = await mocks(page)
  await page.goto('/newsletter/confirm?token=test-link&lang=de')
  expect(posted).toHaveLength(0)
  await page.getByRole('button', { name: 'Abonnement bestätigen', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('bestätigt')
  expect(posted[0].path).toBe('/api/newsletter/confirm')
  await page.goto('/newsletter/unsubscribe?token=test-unsubscribe&lang=en')
  expect(posted).toHaveLength(1)
  await page.getByRole('button', { name: 'Unsubscribe from newsletter', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('unsubscribed')
  expect(posted[1].path).toBe('/api/newsletter/unsubscribe')
})

test('email web link opens the correct German News', async ({ page }) => {
  await mocks(page); await page.goto('/media?section=news&newsId=42&lang=de')
  await expect(page).toHaveURL(/\/news\?newsId=42&lang=de$/)
  await expect(page.locator('.news-details:visible')).toBeVisible()
  const expandedNews = page.locator('.news-item').filter({ has: page.locator('.news-details:visible') })
  await expect(expandedNews.locator('.news-title')).toHaveText('Deutsche Neuigkeiten')
  await expect(page.locator('.news-rich strong')).toHaveText('Freunde')
  await expect(page.getByRole('link', { name: /Video ansehen/ })).toHaveAttribute('href', 'https://example.com/video')
  await page.locator('.website-language summary').click()
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await expect(page).toHaveURL(/\/news\?newsId=42&lang=en$/)
  await page.reload()
  await expect(page.locator('.news-rich strong')).toHaveText('friends')
})

test('stale local administrator information cannot open management without a server token', async ({ page }) => {
  await mocks(page)
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('user', JSON.stringify({ username: 'forged-admin' })) })
  await page.goto('/admin'); await expect(page).toHaveURL(/\/login/)
})

test('administrator edits both languages and confirms audience before sending', async ({ page }, testInfo) => {
  const audience = { total: 1, en: 0, de: 1 }
  const posted = await mocks(page, { admin: true, audience })
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await admin.getByRole('button', { name: '수정', exact: true }).click()
  await admin.getByLabel('영어 제목').fill('Updated English title')
  await admin.getByRole('button', { name: 'Deutsch', exact: true }).click()
  await admin.getByLabel('독일어 제목').fill('Aktualisierte Neuigkeiten')
  await expect(admin.getByRole('textbox', { name: '뉴스레터 본문' })).toContainText('Hallo')
  await admin.getByLabel('게시·발송 방식').selectOption('publish-and-send')
  await admin.getByRole('button', { name: '게시하고 발송하기', exact: true }).click()
  await expect(page.locator('.dialog-body')).toContainText('영어 0명, 독일어 1명')
  await expect(page.locator('.dialog-body')).toContainText('대상은 총 1명')
  expect(posted.filter(p => p.path.endsWith('/send'))).toHaveLength(0)
  await page.locator('.dialog-footer').getByRole('button', { name: '확인', exact: true }).click()
  await expect(admin.getByRole('status')).toContainText('발송 대기열')
  expect(posted.filter(p => p.path.endsWith('/send'))).toHaveLength(1)
  expect(posted.find(p => p.path.endsWith('/send')).data.expectedAudience).toEqual(audience)
  await page.screenshot({ path: testInfo.outputPath('admin-newsletter.png'), fullPage: true })
})

test('administrator can queue each language once on the same newsletter', async ({ page }) => {
  const posted = await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window === window.top) localStorage.setItem('token', 'test-token') })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await admin.getByRole('button', { name: '수정', exact: true }).click()
  const target = admin.getByLabel('발송 대상', { exact: true })
  await expect(target).toHaveCount(0)
  await admin.getByLabel('게시·발송 방식').selectOption('send-only')
  await expect(target).toHaveValue('all')
  await target.selectOption('en')
  const send = admin.getByRole('button', { name: '발송하기', exact: true })
  const confirm = page.locator('.dialog-footer').getByRole('button', { name: '확인', exact: true })
  await send.click()
  await expect(page.locator('.dialog-body')).toContainText('영어 구독자 1명')
  await confirm.click()
  await expect(target).toHaveValue('de')
  await expect(target.locator('option')).toHaveText(['독일어 구독자만'])
  await send.click()
  await expect(page.locator('.dialog-body')).toContainText('독일어 구독자 1명')
  await confirm.click()
  await expect(send).toBeDisabled()
  await expect(target).toHaveCount(0)
  expect(posted.filter(p => p.path.endsWith('/send')).map(p => p.data.audienceLanguage)).toEqual(['en', 'de'])
  await admin.getByRole('button', { name: '발송 기록', exact: true }).click()
  await expect(admin.getByRole('cell', { name: '영어 구독자만' })).toBeVisible()
  await expect(admin.getByRole('cell', { name: '독일어 구독자만' })).toBeVisible()
})

test('Media preserves the regular News form and links generated posts to Newsletter editing', async ({ page }, testInfo) => {
  const posted = await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '미디어 관리 메뉴' }).click()
  await page.getByRole('button', { name: 'News', exact: true }).click()
  const newsTab = page.locator('.news-tab')
  await expect(newsTab).toBeVisible()
  await expect(page.locator('.newsletter-admin')).toHaveCount(0)
  const form = newsTab.locator('.crud-form')
  await form.locator('input[type=date]').fill('2026-10-07')
  await form.getByPlaceholder('제목을 입력하세요').fill('New regular announcement')
  await form.getByPlaceholder('설명을 입력하세요').fill('Plain News content')
  await form.getByRole('button', { name: '등록', exact: true }).click()
  await expect(newsTab.getByRole('cell', { name: 'New regular announcement', exact: true })).toBeVisible()
  expect(posted.find(p => p.path === '/api/media/news').data).toMatchObject({ title: 'New regular announcement', description: 'Plain News content' })
  expect(posted.filter(p => p.path.endsWith('/send'))).toHaveLength(0)
  const generatedRow = newsTab.getByRole('row').filter({ hasText: 'English announcement' })
  await expect(generatedRow.getByRole('button')).toHaveCount(2)
  await page.screenshot({ path: testInfo.outputPath('admin-regular-news.png'), fullPage: true })
  const listRequest = page.waitForRequest(r => new URL(r.url()).pathname === '/api/admin/news')
  await generatedRow.getByRole('button', { name: 'Newsletter에서 수정' }).click()
  expect(new URL((await listRequest).url()).searchParams.get('source')).toBe('NEWSLETTER')
  await expect(page.getByRole('tab', { name: '뉴스레터 관리 메뉴' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.newsletter-admin').getByLabel('영어 제목')).toHaveValue('English announcement')
  await expect(page.locator('.newsletter-admin').getByRole('cell', { name: 'Regular News', exact: true })).toHaveCount(0)
})

test('sent newsletter can be removed from News with failure recovery while keeping history and web view', async ({ page }) => {
  await mocks(page, { admin: true, sent: true })
  await page.addInitScript(() => { if (window === window.top) localStorage.setItem('token', 'test-token') })
  let attempts = 0, release
  const pending = new Promise(resolve => { release = resolve })
  await page.route('**/api/admin/news/42', async route => {
    if (route.request().method() !== 'DELETE') return route.fallback()
    attempts++
    if (attempts === 1) return route.fulfill({ status: 500, json: { success: false, error: { message: 'Delete failed' } } })
    await pending
    return route.fallback()
  })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '미디어 관리 메뉴' }).click()
  await page.getByRole('button', { name: 'News', exact: true }).click()
  const tab = page.locator('.news-tab')
  const remove = tab.getByRole('button', { name: 'English announcement 목록에서 삭제', exact: true })
  await remove.click()
  await expect(page.locator('.dialog-body')).toContainText('발송 기록은 유지')
  await page.locator('.dialog-footer').getByRole('button', { name: '취소', exact: true }).click()
  expect(attempts).toBe(0)
  await remove.click()
  await page.locator('.dialog-footer').getByRole('button', { name: '확인', exact: true }).click()
  await expect(page.locator('.dialog-body')).toContainText('Delete failed')
  await page.locator('.dialog-footer').getByRole('button').click()
  await expect(remove).toBeEnabled()
  await remove.click()
  await page.locator('.dialog-footer').getByRole('button', { name: '확인', exact: true }).click()
  await expect(tab.getByRole('status')).toContainText('삭제 중')
  await expect(remove).toBeDisabled()
  release()
  await expect(tab.getByRole('status')).toContainText('News 목록에서 삭제했습니다')
  await expect(remove).toHaveCount(0)
  expect(attempts).toBe(2)
  await page.reload()
  await page.getByRole('tab', { name: '미디어 관리 메뉴' }).click()
  await page.getByRole('button', { name: 'News', exact: true }).click()
  await expect(page.locator('.news-tab').getByRole('cell', { name: news.title, exact: true })).toHaveCount(0)
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  await expect(page.locator('.newsletter-admin').getByRole('row').filter({ hasText: news.title })).toContainText('보관')
  await page.locator('.newsletter-admin').getByRole('button', { name: '발송 기록', exact: true }).click()
  await expect(page.locator('.newsletter-admin').getByRole('cell', { name: news.title, exact: true })).toBeVisible()
  await page.goto('/media?section=news&newsId=42')
  await expect(page.getByText(news.title, { exact: true })).toBeVisible()
  await expect(page.getByText('Hello friends', { exact: true })).toBeVisible()
  await openNewsMenu(page)
  await expect(page).toHaveURL(/\/news$/)
  await expect(page.getByText(news.title, { exact: true })).toHaveCount(0)
  await page.reload()
  await expect(page.getByText(news.title, { exact: true })).toHaveCount(0)
})

test('returning to News refreshes a list that was archived while the page stayed open', async ({ page }) => {
  await mocks(page)
  await page.goto('/news')
  await expect(page.getByText(news.title, { exact: true })).toBeVisible()
  await page.route('**/api/media/news', route => route.fulfill({ json: { success: true, data: [] } }))
  await openNewsMenu(page)
  await expect(page.getByText(news.title, { exact: true })).toHaveCount(0)
})

test('late email web view response cannot restore an archived post after opening the News list', async ({ page }) => {
  await mocks(page)
  await page.route('**/api/media/news', route => route.fulfill({ json: { success: true, data: [] } }))
  let release, started
  const pending = new Promise(resolve => { release = resolve })
  const requested = new Promise(resolve => { started = resolve })
  await page.route('**/api/media/news/42', async route => {
    started()
    await pending
    await route.fulfill({ json: { success: true, data: { ...news, status: 'PUBLISHED', archived: true } } })
  })
  await page.goto('/media?section=news&newsId=42')
  await requested
  await openNewsMenu(page)
  await expect(page).toHaveURL(/\/news$/)
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/media/news/42')
  release()
  await (await response).finished()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(page.locator('.news-item')).toHaveCount(0)
})

test('a failed mail-link detail request leaves the public News list visible', async ({ page }) => {
  await mocks(page)
  await page.route('**/api/media/news/99', route => route.fulfill({ status: 500, json: { success: false } }))
  const detail = page.waitForResponse(response => new URL(response.url()).pathname === '/api/media/news/99')
  await page.goto('/media?section=news&newsId=99')
  expect((await detail).status()).toBe(500)
  await expect(page.getByText('Regular News', { exact: true })).toBeVisible()
  await expect(page.locator('.news-details:visible')).toHaveCount(0)
})

test('regular News clears its description and prevents duplicate registration while saving', async ({ page }) => {
  await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '미디어 관리 메뉴' }).click()
  await page.getByRole('button', { name: 'News', exact: true }).click()
  const tab = page.locator('.news-tab'), form = tab.locator('.crud-form')
  await tab.getByRole('button', { name: 'Regular News 수정', exact: true }).click()
  await form.getByPlaceholder('설명을 입력하세요').fill('')
  const update = page.waitForRequest(r => r.method() === 'PUT' && new URL(r.url()).pathname === '/api/media/news/7')
  await form.getByRole('button', { name: '수정', exact: true }).click()
  expect((await update).postDataJSON()).toMatchObject({ description: '', version: 0 })
  await expect(tab.getByRole('row').filter({ hasText: 'Regular News' })).not.toContainText('Regular description')
  await expect(form.getByPlaceholder('제목을 입력하세요')).toHaveAttribute('maxlength', '255')
  await expect(form.getByPlaceholder('설명을 입력하세요')).toHaveAttribute('maxlength', '1000')

  let release, creates = 0
  const pending = new Promise(resolve => { release = resolve })
  await page.route('**/api/media/news', async route => {
    if (route.request().method() === 'POST') { creates++; await pending }
    await route.fallback()
  })
  await form.locator('input[type=date]').fill('2026-10-30')
  await form.getByPlaceholder('제목을 입력하세요').fill('Single announcement')
  await form.getByRole('button', { name: '등록', exact: true }).click()
  await expect(form.getByRole('button', { name: '저장 중…', exact: true })).toBeDisabled()
  await form.dispatchEvent('submit')
  release()
  await expect(tab.getByRole('cell', { name: 'Single announcement', exact: true })).toBeVisible()
  expect(creates).toBe(1)
})

test('Newsletter publishes to News with SMTP disabled without sending email', async ({ page }) => {
  const posted = await mocks(page, { admin: true, available: false })
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await admin.getByRole('row').filter({ hasText: 'English announcement' }).getByRole('button', { name: '수정', exact: true }).click()
  await admin.getByRole('button', { name: '게시하기', exact: true }).click()
  await expect(admin.getByRole('status')).toContainText('News에 게시했습니다.')
  expect(posted.filter(p => p.path.endsWith('/publish'))).toHaveLength(1)
  expect(posted.filter(p => p.path.endsWith('/send'))).toHaveLength(0)
})

test('newsletter publication shows progress at the action and confirms the persisted result', async ({ page }, testInfo) => {
  await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  let release
  const waiting = new Promise(resolve => { release = resolve })
  await page.route('**/api/admin/news/42/publish', async route => { await waiting; await route.fallback() })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await admin.getByRole('row').filter({ hasText: 'English announcement' }).getByRole('button', { name: '수정', exact: true }).click()
  await admin.getByRole('button', { name: '게시하기', exact: true }).click()
  const feedback = admin.getByRole('status')
  await expect(feedback).toContainText('News에 게시 중')
  await expect(feedback.getByRole('progressbar')).toBeVisible()
  await expect(feedback).toBeInViewport()
  await expect(admin.getByLabel('영어 제목')).toBeDisabled()
  await expect(admin.getByRole('textbox', { name: '뉴스레터 본문' })).toHaveAttribute('contenteditable', 'false')
  await page.screenshot({ path: testInfo.outputPath('publishing-progress.png') })
  release()
  await expect(feedback).toContainText('News에 게시했습니다')
  await expect(feedback.getByRole('link', { name: '게시글 확인' })).toHaveAttribute('href', '/media?section=news&newsId=42')
  await page.reload()
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  await expect(page.locator('.newsletter-admin tbody tr').first()).toContainText('게시')
})

test('missing content and server publication failures remain visible without clearing drafts', async ({ page }) => {
  const posted = await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await admin.getByRole('button', { name: '수정', exact: true }).click()
  await admin.getByRole('button', { name: 'Deutsch', exact: true }).click()
  await admin.getByLabel('독일어 제목').fill('')
  await admin.getByRole('button', { name: 'English', exact: true }).click()
  await admin.getByRole('textbox', { name: '뉴스레터 본문' }).fill('')
  await admin.getByRole('button', { name: '게시하기', exact: true }).click()
  await expect(admin.getByRole('alert')).toContainText('한 언어의 제목과 본문')
  await expect(admin.getByRole('alert')).toBeInViewport()
  expect(posted.filter(p => p.path.endsWith('/publish'))).toHaveLength(0)
  await admin.getByRole('textbox', { name: '뉴스레터 본문' }).fill('English content')
  await page.route('**/api/admin/news/42/publish', route => route.fulfill({ status: 409, json: { success: false, error: { message: 'News changed. Reload before saving.' } } }))
  await admin.getByRole('button', { name: '게시하기', exact: true }).click()
  await expect(admin.getByRole('alert')).toContainText('News changed')
  await expect(admin.getByLabel('영어 제목')).toHaveValue('English announcement')
  await expect(admin.getByRole('button', { name: '게시하기', exact: true })).toBeEnabled()
})

test('subscriber-only send stays unpublished and can be published later', async ({ page }) => {
  const posted = await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window === window.top) localStorage.setItem('token', 'test-token') })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await admin.getByRole('button', { name: '수정', exact: true }).click()
  const mode = admin.getByLabel('게시·발송 방식')
  await expect(mode).toHaveValue('publish')
  await mode.selectOption('send-only')
  await admin.getByRole('button', { name: '발송하기', exact: true }).click()
  await expect(page.locator('.dialog-body')).toContainText('News에 게시하지 않고 영어 1명, 독일어 1명')
  await page.locator('.dialog-footer').getByRole('button', { name: '확인', exact: true }).click()
  await expect(admin.getByRole('status')).toContainText('구독자 발송 대기열에 등록했습니다')
  await expect(admin.getByRole('link', { name: '게시글 확인' })).toHaveCount(0)
  await expect(admin.getByRole('row', { name: /English announcement/ })).toContainText('미게시 · 발송 등록됨')
  expect(posted.find(request => request.path.endsWith('/send')).data.publishToNews).toBe(false)
  expect(posted.filter(request => request.path.endsWith('/publish'))).toHaveLength(0)
  await mode.selectOption('publish')
  await admin.getByRole('button', { name: '게시하기', exact: true }).click()
  await expect(admin.getByRole('status')).toContainText('News에 게시했습니다')
  expect(posted.filter(request => request.path.endsWith('/send'))).toHaveLength(1)
})

test('subscriber send shows queue progress and preserves the draft on failure before retry', async ({ page }) => {
  await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  let release
  const pending = new Promise(resolve => { release = resolve })
  await page.route('**/api/admin/news/42/send', async route => {
    await pending
    await route.fulfill({ status: 503, json: { success: false, error: { message: 'SMTP is paused. Check settings and resume first.' } } })
  })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await admin.getByRole('button', { name: '수정', exact: true }).click()
  await admin.getByLabel('게시·발송 방식').selectOption('publish-and-send')
  await admin.getByRole('button', { name: '게시하고 발송하기', exact: true }).click()
  await page.locator('.dialog-footer').getByRole('button', { name: '확인', exact: true }).click()
  await expect(admin.getByRole('status')).toContainText('구독자 발송 등록 중')
  await expect(admin.getByRole('progressbar')).toBeInViewport()
  release()
  await expect(admin.getByRole('alert')).toContainText('SMTP is paused')
  await expect(admin.getByLabel('영어 제목')).toHaveValue('English announcement')
  await page.unroute('**/api/admin/news/42/send')
  await admin.getByLabel('게시·발송 방식').selectOption('publish-and-send')
  await admin.getByRole('button', { name: '게시하고 발송하기', exact: true }).click()
  await page.locator('.dialog-footer').getByRole('button', { name: '확인', exact: true }).click()
  await expect(admin.getByRole('status')).toContainText('발송 대기열에 등록했습니다')
  await expect(admin.getByRole('row').filter({ hasText: 'English announcement' })).toContainText('발송 등록됨')
})

for (const language of ['en', 'de']) {
  test(`newsletter saves publishes and queues with ${language} content only`, async ({ page }) => {
    const posted = await mocks(page, { admin: true })
    await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
    await page.goto('/admin')
    await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
    const admin = page.locator('.newsletter-admin')
    if (language === 'de') await admin.getByRole('button', { name: 'Deutsch', exact: true }).click()
    await admin.getByLabel(language === 'de' ? '독일어 제목' : '영어 제목').fill('Single language title')
    await admin.getByRole('textbox', { name: '뉴스레터 본문' }).fill('Single language body')
    await admin.getByRole('button', { name: '저장', exact: true }).click()
    await expect(admin.getByRole('status')).toContainText('서버에 저장했습니다')
    const draft = posted.find(request => request.path === '/api/admin/news').data
    expect(draft[language === 'de' ? 'bodyEn' : 'bodyDe'].replace(/<[^>]+>/g, '').trim()).toBe('')
    expect(draft[language === 'de' ? 'title' : 'titleDe']).toBe('')
    await admin.getByRole('button', { name: '게시하기', exact: true }).click()
    await expect(admin.getByRole('status')).toContainText('News에 게시했습니다')
    await admin.getByLabel('게시·발송 방식').selectOption('publish-and-send')
    await admin.getByRole('button', { name: '게시하고 발송하기', exact: true }).click()
    await page.locator('.dialog-footer').getByRole('button', { name: '확인', exact: true }).click()
    await expect(admin.getByRole('status')).toContainText('발송 대기열에 등록했습니다')
    expect(posted.filter(request => request.path.endsWith('/send'))).toHaveLength(1)
  })
}

test('German-only published content stays visible on the English website with empty English editor markup', async ({ page }) => {
  await mocks(page)
  await page.route('**/api/media/news', route => route.fulfill({ json: { success: true, data: [{
    id: 88, date: '2026-10-30', title: 'Deutsche Nachricht', titleDe: 'Deutsche Nachricht',
    bodyEn: '<p></p>', bodyDe: '<p>Nur deutscher Inhalt</p>', imageUrls: [], source: 'NEWSLETTER', status: 'PUBLISHED'
  }] } }))
  await page.goto('/media?section=news&newsId=88')
  await expect(page.locator('.news-description')).toContainText('Nur deutscher Inhalt')
})

test('newsletter deletion persists after reload and failed deletion keeps the server row', async ({ page }) => {
  await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await page.route('**/api/admin/news/42', route => route.request().method() === 'DELETE' ? route.fulfill({ status: 500, json: { success: false, error: { message: 'Delete failed' } } }) : route.fallback())
  await admin.getByRole('button', { name: '삭제', exact: true }).click()
  await page.locator('.dialog-footer').getByRole('button', { name: '확인', exact: true }).click()
  await expect(admin.getByRole('alert')).toContainText('Delete failed')
  await expect(admin.getByRole('cell', { name: 'English announcement', exact: true })).toBeVisible()
  await page.unroute('**/api/admin/news/42')
  await admin.getByRole('button', { name: '삭제', exact: true }).click()
  await page.locator('.dialog-footer').getByRole('button', { name: '확인', exact: true }).click()
  await expect(admin.getByRole('status')).toContainText('서버에서 글을 삭제했습니다')
  await expect(admin.getByRole('cell', { name: 'English announcement', exact: true })).toHaveCount(0)
  await page.reload()
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  await expect(page.locator('.newsletter-admin')).toContainText('저장된 뉴스레터 글이 없습니다')
})

test('Newsletter subscriber list shows dates, counts, translated states and search filters', async ({ page }, testInfo) => {
  await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await admin.getByRole('button', { name: '구독자', exact: true }).click()
  await expect(admin).toContainText('전체 신청자 4명 · 구독 중 2명')
  await expect(admin.getByRole('cell', { name: '이전 인증 대기', exact: true })).toBeVisible()
  await expect(admin.getByRole('cell', { name: '구독 중', exact: true })).toHaveCount(2)
  await expect(admin.getByRole('columnheader', { name: '신청일' })).toBeVisible()
  await expect(admin.getByRole('cell', { name: /2026/ })).toHaveCount(4)
  await admin.getByLabel('수신 언어').selectOption('de')
  await admin.getByLabel('구독 상태').selectOption('PENDING')
  await admin.getByLabel('구독자 검색').fill('PENDING@')
  await expect(admin).toContainText('검색 결과 1명')
  await expect(admin.getByRole('cell', { name: 'pending@example.com', exact: true })).toBeVisible()
  await expect(admin.getByRole('cell', { name: 'two@example.com', exact: true })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('admin-subscribers.png'), fullPage: true })
  await admin.getByLabel('구독자 검색').fill('missing')
  await expect(admin).toContainText('조건에 맞는 구독자가 없습니다.')
})

test('administrator can cancel a subscriber exclusion', async ({ page }) => {
  await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window === window.top) localStorage.setItem('token', 'test-token') })
  let restores = 0
  const subscriber = { id: 4, email: 'ex.cluded@gmail.com', language: 'en', status: 'EXCLUDED', restoreStatus: 'ACTIVE' }
  const otherAlias = { ...subscriber, id: 5, email: 'excluded@gmail.com', restoreStatus: 'UNSUBSCRIBED' }
  const restored = [{ ...subscriber, status: 'ACTIVE', restoreStatus: null }, { ...otherAlias, status: 'UNSUBSCRIBED', restoreStatus: null }]
  await page.route('**/api/admin/newsletter/subscribers', route => route.fulfill({ json: { success: true, data: restores ? restored : [subscriber, otherAlias] } }))
  await page.route('**/api/admin/newsletter/subscribers/4/restore', route => {
    restores++
    return route.fulfill({ json: { success: true, data: restored[0] } })
  })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await admin.getByRole('button', { name: '구독자', exact: true }).click()
  const row = admin.getByRole('row').filter({ hasText: subscriber.email })
  await row.getByRole('button', { name: '발송 제외 취소' }).click()
  const dialog = admin.locator('.dialog-content')
  await expect(dialog).toContainText('구독 중')
  await expect(dialog).toContainText('이 Gmail 받은편지함')
  await dialog.getByRole('button', { name: '취소', exact: true }).click()
  expect(restores).toBe(0)
  await row.getByRole('button', { name: '발송 제외 취소' }).click()
  await dialog.getByRole('button', { name: '확인', exact: true }).click()
  await expect(row.getByRole('cell', { name: '구독 중', exact: true })).toBeVisible()
  await expect(row.getByRole('button', { name: '발송 제외', exact: true })).toBeVisible()
  await expect(admin.getByRole('row').filter({ hasText: otherAlias.email }).getByRole('cell', { name: '구독 해지', exact: true })).toBeVisible()
  expect(restores).toBe(1)
})

for (const failure of [404, 500, 'network', 'invalid']) {
  test(`status failure ${failure} stays inline and can retry`, async ({ page }) => {
    const posted = await mocks(page)
    let fail = true
    await page.route('**/api/newsletter/status', route => {
      if (!fail) return route.fulfill({ json: { success: true, data: { available: true } } })
      if (failure === 'network') return route.abort('failed')
      if (failure === 'invalid') return route.fulfill({ json: { success: true, data: {} } })
      return route.fulfill({ status: failure, json: { success: false } })
    })
    await page.goto('/news')
    const signup = page.locator('.newsletter-signup')
    await expect(signup.getByRole('alert')).toContainText('could not check')
    await expect(signup).not.toContainText('currently unavailable')
    await expect(page.getByText('요청한 리소스를 찾을 수 없습니다.', { exact: true })).toHaveCount(0)
    await signup.getByLabel('Email address').fill('preserved@example.com')
    await signup.getByLabel('Newsletter language').selectOption('de')
    await signup.getByRole('checkbox').check()
    await expect(signup.getByRole('button', { name: 'Subscribe', exact: true })).toBeDisabled()
    await signup.locator('form').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(posted.filter(p => p.path.endsWith('/subscribe'))).toHaveLength(0)
    fail = false
    await signup.getByRole('button', { name: 'Try again' }).click()
    await expect(signup.getByRole('button', { name: 'Subscribe', exact: true })).toBeEnabled()
    await expect(signup.getByLabel('Email address')).toHaveValue('preserved@example.com')
    await expect(signup.getByLabel('Newsletter language')).toHaveValue('de')
    await expect(signup.getByRole('checkbox')).toBeChecked()
  })
}

test('status loading and German disabled copy', async ({ page }) => {
  await mocks(page)
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('twiiiins-website-language', 'de') })
  let release
  const pending = new Promise(resolve => { release = resolve })
  await page.route('**/api/newsletter/status', async route => {
    await pending
    await route.fulfill({ json: { success: true, data: { available: false } } })
  })
  await page.goto('/news')
  const signup = page.locator('.newsletter-signup')
  await expect(signup).toContainText('Die Verfügbarkeit wird geprüft')
  await expect(signup.getByRole('button', { name: 'Abonnieren', exact: true })).toBeDisabled()
  await signup.getByLabel('E-Mail-Adresse').fill('loading@example.com')
  release()
  await expect(signup).toContainText('derzeit nicht verfügbar')
  await expect(signup.getByLabel('E-Mail-Adresse')).toHaveValue('loading@example.com')
  await expect(signup.getByRole('button', { name: 'Abonnieren', exact: true })).toBeDisabled()
})

test('real subscription prevents duplicates and preserves inputs on failure', async ({ page }) => {
  await mocks(page)
  let release, count = 0
  const pending = new Promise(resolve => { release = resolve })
  await page.route('**/api/newsletter/subscribe', async route => {
    count++
    await pending
    await route.fulfill({ status: 503, json: { success: false } })
  })
  await page.goto('/news')
  const signup = page.locator('.newsletter-signup')
  await signup.getByLabel('Email address').fill('reader@example.com')
  await signup.getByRole('checkbox').check()
  await signup.getByRole('button', { name: 'Subscribe', exact: true }).click()
  await expect(signup.getByRole('button', { name: 'Sending…' })).toBeDisabled()
  await signup.locator('form').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  release()
  await expect(signup.getByRole('status')).toContainText('could not process')
  await expect(signup.getByLabel('Email address')).toHaveValue('reader@example.com')
  expect(count).toBe(1)
  await expect(signup.getByRole('button', { name: 'Subscribe', exact: true })).toBeDisabled()
})


test('signup sends a Turnstile token and refreshes verification after rejection', async ({ page }) => {
  await mocks(page)
  await page.route('**/api/newsletter/status', route => route.fulfill({
    json: { success: true, data: { available: true, turnstileSiteKey: 'test-site-key' } }
  }))
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', route => route.fulfill({
    contentType: 'application/javascript',
    body: `let options;
      window.completeChallenge = token => options.callback(token);
      window.turnstile = {
        render: (_container, config) => { options = config; return 'widget'; },
        reset: () => {},
        remove: () => {}
      };`
  }))
  const tokens = []
  await page.route('**/api/newsletter/subscribe', route => {
    tokens.push(route.request().postDataJSON().turnstileToken)
    return route.fulfill({ status: tokens.length === 1 ? 403 : 200, json: { success: tokens.length > 1 } })
  })
  await page.goto('/news')
  const signup = page.locator('.newsletter-signup')
  const button = signup.getByRole('button', { name: 'Subscribe', exact: true })
  await signup.getByLabel('Email address').fill('reader@example.com')
  await signup.getByRole('checkbox').check()
  await page.waitForFunction(() => typeof window.completeChallenge === 'function')
  await expect(button).toBeDisabled()
  await page.evaluate(() => window.completeChallenge('first-token'))
  await button.click()
  await expect(signup.getByRole('status')).toContainText('Verification failed')
  await expect(signup.getByLabel('Email address')).toHaveValue('reader@example.com')
  await expect(button).toBeDisabled()
  await page.evaluate(() => window.completeChallenge('second-token'))
  await button.click()
  await expect(signup.getByRole('status')).toContainText('Thank you for subscribing')
  expect(tokens).toEqual(['first-token', 'second-token'])
})

test('administrator live preview uses unsaved draft, ignores stale responses and retries inline', async ({ page }) => {
  await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  const calls = [], writes = []
  let first, failure = false
  page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/admin/news') writes.push(request.url()) })
  await page.route('**/api/admin/newsletter/preview', async route => {
    const data = route.request().postDataJSON()
    calls.push(data)
    if (calls.length === 1) { first = route; return }
    if (failure) return route.fulfill({ status: 500, json: { success: false } })
    await route.fulfill({ json: { success: true, data: { title: data.title, html: `<h1>${data.title}</h1><p>${data.eventWhenEn || ''}</p>` } } })
  })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  await expect.poll(() => calls.length).toBe(1)
  await page.getByLabel('영어 제목').fill('Unsaved version one')
  await page.getByLabel('영어 제목').fill('Newest unsaved title')
  const frame = page.frameLocator('iframe[title="발송 메일 실시간 미리보기"]')
  await expect(frame.getByRole('heading')).toHaveText('Newest unsaved title')
  expect(calls.at(-1).title).toBe('Newest unsaved title')
  await first.fulfill({ json: { success: true, data: { title: 'Stale', html: '<h1>Stale</h1>' } } })
  await expect(frame.getByRole('heading')).toHaveText('Newest unsaved title')
  failure = true
  await page.getByLabel('영어 제목').fill('After retry')
  const preview = page.locator('.mail-preview')
  await expect(preview.getByRole('alert')).toBeVisible()
  await expect(frame.getByRole('heading')).toHaveText('Newest unsaved title')
  failure = false
  await preview.getByRole('button', { name: '다시 시도' }).click()
  await expect(frame.getByRole('heading')).toHaveText('After retry')
  await expect(preview.getByRole('alert')).toHaveCount(0)
  expect(writes).toEqual([])
})


test('administrator sees actionable configuration issues without secret values', async ({ page }) => {
  await mocks(page, { admin: true })
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  await page.route('**/api/admin/newsletter/settings', route => route.fulfill({ json: { success: true, data: { available: false, perMinute: 10, dailyLimit: 300, paused: false, testRecipients: [], configurationIssues: ['NEWSLETTER_DISABLED', 'SMTP_HOST_MISSING', 'TOKEN_KEY_TOO_SHORT'] } } }))
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await expect(admin.getByRole('button', { name: '설정', exact: true })).toHaveCount(0)
  await admin.getByText('메일 발송을 사용할 수 없습니다', { exact: true }).click()
  const issues = page.locator('.configuration-issues')
  await expect(issues).toContainText('뉴스레터 활성화 설정이 꺼져 있습니다.')
  await expect(issues).toContainText('SMTP 서버 주소를 설정하세요.')
  await expect(issues).toContainText('최소 32자')
  await expect(issues.getByRole('listitem')).toHaveCount(3)
})

test('administrator uploads PDF newsletter without body and visitors can preview or download it on /news', async ({ page }) => {
  await mocks(page, { admin: true })
  await page.route('**/uploads/file/dec-2026.pdf', route => route.fulfill({ contentType: 'application/pdf', body: Buffer.from('%PDF-1.4\n%%EOF\n') }))
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('token', 'test-token') })
  await page.goto('/admin')
  await page.getByRole('tab', { name: '뉴스레터 관리 메뉴' }).click()
  const admin = page.locator('.newsletter-admin')
  await admin.getByRole('button', { name: 'PDF 업로드', exact: true }).click()
  await admin.getByLabel('영어 PDF 파일').setInputFiles({ name: 'TWIIIINS-Dec-2026.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') })
  await expect(admin.getByRole('status')).toContainText('PDF를 업로드했습니다')
  await expect(admin.getByLabel('영어 제목')).toHaveValue('TWIIIINS-Dec-2026')
  await expect(admin.locator('.attachment-badge')).toContainText('TWIIIINS-Dec-2026.pdf')
  await admin.getByRole('button', { name: '게시하기', exact: true }).click()
  await expect(admin.getByRole('status')).toContainText('News에 게시했습니다')

  await page.goto('/news')
  const item = page.locator('.news-item', { hasText: 'TWIIIINS-Dec-2026' })
  await expect(item).toContainText('PDF')
  await item.locator('.news-preview').click()
  await expect(item.locator('iframe.news-pdf-frame')).toHaveAttribute('src', '/uploads/file/dec-2026.pdf')
  await expect(item.getByRole('link', { name: /Open PDF/ })).toHaveAttribute('href', '/uploads/file/dec-2026.pdf')
  await expect(item.getByRole('link', { name: 'Download PDF' })).toHaveAttribute('download', 'TWIIIINS-Dec-2026.pdf')
})
