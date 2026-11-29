import { test, expect, publicApi } from './support/fixtures'
import AxeBuilder from '@axe-core/playwright'

const pages = ['/', '/about', '/projects', '/concerts', '/media', '/news', '/shop', '/contact', '/privacy', '/login']
for (const path of pages) {
  test(`public route survives direct access and reload: ${path}`, async ({ page }) => {
    await publicApi(page)
    await page.goto(path); await expect(page.locator('#app')).not.toBeEmpty()
    await page.reload(); await expect(page.locator('#app')).not.toBeEmpty()
    await expect(page.locator('main, h1, .home').first()).toBeVisible()
    await expect(page.locator('.navbar .website-language summary')).toBeVisible()
  })
}
test('history and navigation keep the correct page', async ({ page, isMobile }) => {
  await publicApi(page); await page.goto('/shop')
  if (isMobile) await page.locator('.hamburger-button').click()
  await page.getByRole('link', { name: 'ABOUT', exact: true }).filter({ visible: true }).click()
  await expect(page).toHaveURL(/\/about$/); await page.goBack(); await expect(page).toHaveURL(/\/shop$/)
  await page.goForward(); await expect(page).toHaveURL(/\/about$/)
})
test('shop has a usable email order link in both languages', async ({ page }) => {
  await publicApi(page); await page.goto('/shop')
  await expect(page.getByRole('heading', { name: 'Only The Beginning' })).toBeVisible()
  await expect(page.locator('.album-price')).toHaveText('€13')
  const link = page.locator('.order-button'); const url = new URL(await link.getAttribute('href'))
  expect(url.protocol).toBe('mailto:'); expect(url.pathname).toBe('contact@twiiiins.com')
  expect(url.searchParams.get('subject')).toBe('TWIIIINS – Only The Beginning CD order')
  await page.locator('.website-language summary').click(); await page.getByRole('button', { name: 'Deutsch', exact: true }).click()
  await expect(link).toContainText('Per E-Mail bestellen'); await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
})

test('Shop keeps the order button visible on both sides of the compact desktop layout', async ({ page }) => {
  await publicApi(page)
  await page.goto('/shop')
  for (const width of [1101, 1100, 1009, 900, 769]) {
    await page.setViewportSize({ width, height: 780 })
    await expect(page.locator('.order-button')).toBeInViewport({ ratio: 1 })
  }
})

test('News leaves the form usable above the mobile footer', async ({ page }) => {
  await publicApi(page)
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/news')
  const email = page.getByLabel('Email address')
  expect(await email.evaluate(input => {
    const { left, top, width, height } = input.getBoundingClientRect()
    return document.elementFromPoint(left + width / 2, top + height / 2) === input
  })).toBe(true)
  await expect(page.locator('.sns-links')).toHaveCSS('position', 'static')
  await expect(page.locator('.legal-footer')).toHaveCSS('position', 'static')
})

test('project, media and concert controls support keyboard activation', async ({ page, isMobile }) => {
  const project = { id: 7, title: 'Keyboard project', urlSlug: 'keyboard-project', coverImageUrl: '/Website_logo.jpg' }
  await publicApi(page, {
    '/api/projects': [project], '/api/projects/slug/keyboard-project': project,
    '/api/concerts': [{ id: 1, date: '2026-12-19', name: 'Keyboard concert', location: 'Munich', fullLocation: 'Concert hall', isPast: false }],
  })
  await page.goto('/projects')
  await page.getByRole('link', { name: 'Keyboard project' }).press('Enter')
  await expect(page).toHaveURL(/\/projects\/keyboard-project$/)

  await page.goto('/media')
  const media = page.locator(isMobile ? '.mobile-nav' : '.media-nav')
  await media.getByRole('link', { name: 'VIDEOS' }).press('Enter')
  await expect(page).toHaveURL(/section=videos/)
  await expect(media.locator('[aria-current="page"]')).toHaveText('VIDEOS')

  await page.goto('/concerts')
  const concert = page.getByRole('button', { name: /Keyboard concert/ })
  await expect(concert).toHaveAttribute('aria-expanded', 'false')
  await concert.press('Space')
  await expect(concert).toHaveAttribute('aria-expanded', 'true')
  const details = page.locator('#concert-details-1')
  await expect(details.locator('.detail-row')).toHaveCount(1)
  await expect(details).toContainText('Concert hall')
})
test('unknown project is handled without a browser crash', async ({ page }) => {
  await publicApi(page)
  await page.route('**/api/projects/slug/missing', route => route.fulfill({ status: 404, json: { success: false, error: { message: 'Not found' } } }))
  await page.goto('/projects/missing'); await expect(page.locator('.project-detail')).toBeVisible()
  await expect(page.locator('.project-detail')).not.toBeEmpty()
})
test('principal page landmarks and forms have no serious accessibility violations', async ({ page }) => {
  await publicApi(page)
  for (const path of ['/login', '/contact', '/news', '/shop', '/privacy']) {
    await page.goto(path)
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(result.violations.filter(v => ['critical', 'serious'].includes(v.impact)), path).toEqual([])
  }
})
for (const width of [320, 390, 768, 1366]) {
  test(`layout contains its content at ${width}px`, async ({ page }) => {
    await publicApi(page)
    await page.setViewportSize({ width, height: 900 })
    for (const path of ['/shop', '/contact', '/news', '/privacy', '/projects', '/concerts']) {
      await page.goto(path)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${path} at ${width}`).toBe(true)
    }
  })
}

test('Media cards fit the available width while resizing across the mobile breakpoint', async ({ page, isMobile }) => {
  const albums = Array.from({ length: 9 }, (_, id) => ({
    id,
    title: 'Deep Into Cold Water',
    artist: 'TWIIIINS',
  }))
  await publicApi(page, { '/api/media/music': albums })
  await page.goto('/media')

  const sizes = isMobile ? [[390, 3], [320, 3]] : [[1440, 5], [1024, 4], [900, 3], [769, 3], [768, 3]]
  const grid = page.locator('.albums-grid')
  await expect(grid.locator('.music-item')).toHaveCount(albums.length)

  for (const [width, columns] of sizes) {
    await page.setViewportSize({ width, height: 900 })
    const menu = page.locator(width <= 768 ? '.mobile-nav' : '.media-nav')
    await expect(menu).toBeVisible()
    const { left, right, covers } = await grid.evaluate(element => {
      const { left, right } = element.getBoundingClientRect()
      const covers = Array.from(element.querySelectorAll('.music-cover'), cover => {
        const { left, right, top, width } = cover.getBoundingClientRect()
        return { left, right, top, width }
      })
      return { left, right, covers }
    })
    expect(covers.filter(cover => cover.top === covers[0].top)).toHaveLength(columns)
    expect(covers.every(cover => cover.left >= left - 1 && cover.right <= right + 1)).toBe(true)
    expect(right).toBeLessThanOrEqual(width)
    expect(left).toBeLessThan(width * 0.4)
    if (width > 768) {
      expect(Math.min(...covers.map(cover => cover.width))).toBeGreaterThanOrEqual(119.5)
      await expect.poll(() => menu.getByRole('heading').evaluateAll(headings => headings.every(heading =>
        heading.getBoundingClientRect().height <= parseFloat(getComputedStyle(heading).lineHeight) + 0.5
      ))).toBe(true)
    }
  }
})

test('Concert places group headings above the lists when the list area narrows', async ({ page, isMobile }) => {
  await publicApi(page, {
    '/api/concerts': [
      { id: 1, date: '2026-12-19', name: 'Upcoming concert', location: 'Munich [DE]', isPast: false },
      { id: 2, date: '2025-10-25', name: 'Past concert', location: 'Linz [AT]', isPast: true },
    ],
  })
  await page.goto('/concerts')
  const cases = isMobile ? [[390, true]] : [[1440, false], [1280, true], [769, true]]

  for (const [width, stacked] of cases) {
    await page.setViewportSize({ width, height: 900 })
    for (const name of ['Upcoming Events', 'Past Events']) {
      const section = page.locator('.events-section').filter({ has: page.getByRole('heading', { name, exact: true }) })
      await expect(section.locator('.event-preview')).toBeVisible()
      const positions = await section.evaluate(group => {
        const heading = group.querySelector('h2').getBoundingClientRect()
        const list = group.querySelector('.events-list').getBoundingClientRect()
        return { headingLeft: heading.left, headingRight: heading.right, headingBottom: heading.bottom, listLeft: list.left, listTop: list.top }
      })
      if (stacked) {
        expect(positions.listLeft).toBeCloseTo(positions.headingLeft)
        expect(positions.listTop).toBeGreaterThanOrEqual(positions.headingBottom)
      } else {
        expect(positions.listLeft).toBeGreaterThan(positions.headingRight)
      }
    }
  }
})

test('News compacts prose spacing while preserving the heading and callout spacing', async ({ page }) => {
  const article = {
    id: 23, date: '2026-06-02', title: 'Regio TV feature', imageUrls: [],
    bodyEn: [
      '<p><strong>June 2, 2026 | TV Feature</strong></p>',
      '<p>We were grateful to take part in the festival.</p>',
      '<p></p>',
      '<p>Regio TV spoke to us about our musical journey.</p>',
      '<p>We would love to be back next year.</p>',
      '<p><a href="https://example.com/feature"><strong>Watch the feature</strong></a></p>',
      '<p>With love,<br>TWIIIINS</p>',
    ].join('\n'),
  }
  await publicApi(page, { '/api/media/news': [article], '/api/media/news/23': article })
  await page.goto('/news')
  await page.getByRole('button', { name: /Regio TV feature/ }).click()
  const body = page.locator('.news-rich')
  await expect(body.locator('p')).toHaveCount(6)
  await expect(body.getByRole('link', { name: 'Watch the feature' })).toHaveAttribute('href', 'https://example.com/feature')
  await expect(body.locator('br')).toHaveCount(1)
  const gaps = await body.locator('p').evaluateAll(paragraphs => paragraphs.slice(1).map((paragraph, index) =>
    Math.round(paragraph.getBoundingClientRect().top - paragraphs[index].getBoundingClientRect().bottom)
  ))
  expect(gaps).toEqual([48, 11, 11, 48, 48])
})

test('external media requires consent, persists the choice and supports revocation', async ({ page }) => {
  await publicApi(page, { '/api/media/videos': [{ id: 1, title: 'Consent video', embedUrl: 'https://www.youtube.com/embed/abcdefghijk' }] })
  let externalRequests = 0
  await page.route('https://www.youtube.com/**', route => { externalRequests++; return route.fulfill({ contentType: 'text/html', body: '<html><body>Local video fixture</body></html>' }) })
  await page.goto('/media?section=videos'); await expect(page.getByRole('button', { name: 'Enable external media' })).toBeVisible()
  expect(externalRequests).toBe(0); await expect(page.locator('iframe')).toHaveCount(0)
  await page.getByRole('button', { name: 'Enable external media' }).click()
  const dialog = page.getByRole('dialog'); await expect(dialog).toBeVisible()
  const result = await new AxeBuilder({ page }).include('.website-dialog').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(result.violations.filter(v => ['critical', 'serious'].includes(v.impact))).toEqual([])
  await dialog.getByRole('button', { name: 'Accept all' }).click()
  await expect(page.locator('iframe')).toHaveCount(1); await expect.poll(() => externalRequests).toBe(1)
  await page.reload(); await expect(page.locator('iframe')).toHaveCount(1)
  const settings = page.getByRole('button', { name: 'Cookie settings', exact: true })
  await settings.click(); await dialog.getByRole('button', { name: 'Reject optional' }).click()
  await expect(page.locator('iframe')).toHaveCount(0); await expect(settings).toBeFocused()
  await settings.click(); await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible(); await expect(settings).toBeFocused()
})
