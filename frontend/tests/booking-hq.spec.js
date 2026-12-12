import { test, expect } from '@playwright/test'

function mockBookingApi(page, initialUser) {
  let currentUser = { ...initialUser }
  let days = [{ date: '2028-02-29', status: 'Open', title: 'Leap Day Gig', city: 'Berlin', version: 1 }]
  let conflictOnce = false

  return {
    enableNextDayConflict() {
      conflictOnce = true
    },
    async attach() {
      await page.route('**/api/**', async (route) => {
        const req = route.request()
        const url = new URL(req.url())
        const path = url.pathname
        if (!path.startsWith('/api/')) {
          return route.continue()
        }
        const method = req.method()

        if (path === '/api/auth/login' && method === 'POST') {
          const body = req.postDataJSON()
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              success: true,
              data: {
                username: currentUser.username,
                role: currentUser.role,
                actorUsername: currentUser.username,
                impersonating: false,
                token: 'mock-booking-token',
                rememberMe: body.rememberMe
              }
            })
          })
        }

        if (path === '/api/auth/me') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, data: currentUser })
          })
        }

        if (path === '/api/auth/users' && method === 'GET') {
          if (currentUser.role !== 'SUPER_ADMIN') {
            return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ success: false }) })
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              success: true,
              data: [
                { id: 1, username: 'chanwoo', role: 'SUPER_ADMIN', active: true },
                { id: 2, username: 'shaggy', role: 'BOOKING', active: true }
              ]
            })
          })
        }

        if (path === '/api/auth/impersonate' && method === 'POST') {
          const body = req.postDataJSON()
          currentUser = {
            username: body.username,
            role: 'BOOKING',
            actorUsername: 'chanwoo',
            impersonating: true
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, data: currentUser })
          })
        }

        if (path === '/api/auth/impersonate/exit' && method === 'POST') {
          currentUser = {
            username: 'chanwoo',
            role: 'SUPER_ADMIN',
            actorUsername: 'chanwoo',
            impersonating: false
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, data: currentUser })
          })
        }

        if (path === '/api/booking/notifications') {
          return route.fulfill({ json: { success: true, data: { unread: 0, items: [] } } })
        }

        if (path === '/api/booking/overview') {
          const overview = {
            year: 2027,
            totalConcerts: 70,
            openDays: 42,
            fixedDays: 18,
            tourWindowsCount: 35,
            byYear: { '2027': 12 },
            byKind: { TWIIIINS: 58, Theatre: 12 },
            byCity: [{ label: 'Berlin', count: 5 }],
            byCountry: [{ label: 'Germany / Other', count: 40 }],
            monthlyAvailability: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, open: 3, fixed: 1, hold: 0, blocked: 0 })),
            upcomingConcerts: []
          }
          if (currentUser.role !== 'BOOKING') {
            overview.privatePipeline = {
              wishConcertsCount: 26,
              festivalLeadsCount: 16,
              venuesCount: 13,
              contactsCount: 6
            }
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, data: overview })
          })
        }

        if (path === '/api/booking/days' && method === 'GET') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, data: days })
          })
        }

        if (path.startsWith('/api/booking/days/') && method === 'PUT') {
          const date = path.split('/').pop()
          const body = req.postDataJSON()
          if (conflictOnce) {
            conflictOnce = false
            return route.fulfill({
              status: 409,
              contentType: 'application/json',
              body: JSON.stringify({
                success: false,
                data: { date, status: 'Fixed', title: 'Server Newer Title', city: 'Vienna', version: 2 },
                error: { code: 'VERSION_CONFLICT', message: 'Conflict' }
              })
            })
          }
          const updated = { ...body, date, version: (body.version || 0) + 1 }
          days = [...days.filter((d) => d.date !== date), updated]
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ success: true, data: updated })
          })
        }

        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, data: [] })
        })
      })
    }
  }
}

test('BOOKING role redirects to /team/booking/overview, blocks private URLs, and has zero horizontal overflow at 320px', async ({ page }) => {
  const api = mockBookingApi(page, { username: 'shaggy', role: 'BOOKING', actorUsername: 'shaggy', impersonating: false })
  await api.attach()

  await page.goto('/login')
  const cookieSave = page.getByRole('button', { name: /Save preferences|Essential only|Accept/i }).first()
  if (await cookieSave.isVisible().catch(() => false)) {
    await cookieSave.click()
  }
  await page.fill('#username', 'shaggy')
  await page.fill('#password', 'secret1234')
  await page.check('#remember-me')
  await page.click('button[type="submit"]')

  await expect(page).toHaveURL(/\/team\/booking\/overview$/)
  await expect(page.getByTestId('overview-stats')).toBeVisible()
  await expect(page.getByTestId('overview-private-stats')).toHaveCount(0)
  await expect(page.getByTestId('switch-to-admin-btn')).toHaveCount(0)

  // Direct URL to forbidden admin-only route redirects back to overview
  await page.goto('/team/booking/wishes')
  await expect(page).toHaveURL(/\/team\/booking\/overview$/)

  // 320px ultra-narrow mobile check: zero horizontal overflow
  await page.setViewportSize({ width: 320, height: 640 })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('concert list opens the shared editor without a calendar draft', async ({ page }) => {
  await mockBookingApi(page, { username: 'shaggy', role: 'BOOKING' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  await page.goto('/team/booking/concerts')
  await page.getByTestId('add-concert-btn').click()
  await page.locator('#bc-date').fill('2028-08-18')
  await page.locator('#bc-title').fill('Summer show')
  await expect(page.locator('#bc-date')).toBeEditable()
  const posting = page.waitForRequest(req => req.url().endsWith('/api/booking/concerts') && req.method() === 'POST')
  await page.getByTestId('concert-save-btn').click()
  expect((await posting).postDataJSON()).not.toHaveProperty('calendarDay')
  await expect(page.getByTestId('concert-modal')).toHaveCount(0)
})

test('restore preview skips empty prototype dates and keeps notes', async ({ page }) => {
  const api = mockBookingApi(page, { username: 'chanwoo', role: 'SUPER_ADMIN', actorUsername: 'chanwoo', impersonating: false })
  await api.attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))

  await page.goto('/team/booking/data')
  const unspecifiedDay = { status: 'Not specified', availability: '  NOT SPECIFIED  ' }
  const backup = {
    days: [
      { date: '2027-05-23', status: 'Fixed' },
      { date: '2027-05-24', ...unspecifiedDay },
      { date: '2027-05-25', ...unspecifiedDay, notes: 'Keep this note' },
      { date: '2027-05-26', status: 'Not specified', availability: '' }
    ],
    history: [], wishes: [], leads: [], venues: [], contacts: [], windows: []
  }
  await page.getByTestId('restore-file-input').setInputFiles({
    name: 'seed-data.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup))
  })
  await expect(page.getByTestId('restore-preview-box').getByText('days: 2', { exact: true })).toBeVisible()
})

test('SUPER_ADMIN navigates 2028-02-29 leap calendar, resolves 409 conflict, switches EN/DE/KO, and uses impersonation banner', async ({ page }) => {
  const api = mockBookingApi(page, { username: 'chanwoo', role: 'SUPER_ADMIN', actorUsername: 'chanwoo', impersonating: false })
  await api.attach()

  await page.addInitScript(() => {
    localStorage.setItem('token', 'mock-booking-token')
  })

  await page.goto('/team/booking/overview')
  await expect(page.getByTestId('overview-private-stats')).toBeVisible()

  // Switch language to Korean and verify UI updates
  await page.getByRole('button', { name: '한국어' }).click()
  await expect(page.locator('h1')).toContainText('개요')

  // Open Calendar and navigate to 2028-02 (leap year)
  await page.goto('/team/booking/calendar')
  await page.getByTestId('cal-next-year').click()
  await page.getByTestId('cal-next-month').click()
  await expect(page.getByTestId('cal-heading')).toHaveText('2028-02')
  const leapCell = page.locator('[data-date="2028-02-29"]')
  await expect(leapCell).toBeVisible()

  // Click 2028-02-29 and trigger 409 conflict recovery UX
  await leapCell.click()
  await expect(page.getByTestId('day-edit-modal')).toBeVisible()
  api.enableNextDayConflict()
  await page.getByTestId('day-save-btn').click()
  await expect(page.getByTestId('conflict-banner')).toBeVisible()
  await page.getByTestId('conflict-load-latest-btn').click()
  await expect(page.locator('#day-title')).toHaveValue('Server Newer Title')
  await page.getByTestId('day-save-btn').click()
  await expect(page.locator('#bc-date')).toHaveValue('2028-02-29')
  await expect(page.locator('#bc-title')).toHaveValue('Server Newer Title')
  await expect(page.locator('#bc-city')).toHaveValue('Vienna')
  await page.locator('.bhq-modal-head button').click()
  await expect(page.locator('#day-title')).toHaveValue('Server Newer Title')
  await page.getByTestId('day-save-btn').click()
  const posting = page.waitForRequest(req => req.url().endsWith('/api/booking/concerts') && req.method() === 'POST')
  await page.getByTestId('concert-save-btn').click()
  expect((await posting).postDataJSON()).toMatchObject({
    date: '2028-02-29', title: 'Server Newer Title', calendarDay: { version: 2, status: 'Fixed' }
  })
  await expect(page.getByTestId('concert-modal')).toHaveCount(0)
  await expect(page.getByTestId('day-edit-modal')).toHaveCount(0)

  // Impersonation banner & return flow (visible on desktop topbar)
  if (await page.getByTestId('impersonate-select').isVisible()) {
    await page.getByTestId('impersonate-select').selectOption('shaggy')
    await expect(page.getByTestId('impersonation-banner')).toBeVisible()
    await page.getByTestId('impersonate-exit-btn').click()
    await expect(page.getByTestId('impersonation-banner')).toHaveCount(0)
  }
})

test('schedule failures preserve the last successful calendar and pending edits', async ({ page }) => {
  await mockBookingApi(page, { username: 'shaggy', role: 'BOOKING' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  let fail = true
  let title = 'First concert'
  await page.route('**/api/booking/concerts', route => fail
    ? route.fulfill({ status: 503, json: { success: false } })
    : route.fulfill({ json: { success: true, data: [{ id: 1, date: '2027-01-15', title }] } }))
  await page.goto('/team/booking/calendar')
  const banner = page.locator('.schedule-status').first()
  const retry = banner.getByTestId('schedule-refresh')
  const cell = page.locator('[data-date="2027-01-15"]')
  await expect(banner.getByRole('alert')).toBeVisible()
  await expect(cell).toHaveCount(0)
  fail = false
  await retry.click()
  await expect(cell).toContainText(title)
  await expect(banner.locator('time')).toBeVisible()
  fail = true
  await retry.click()
  await expect(banner.getByRole('alert')).toBeVisible()
  await expect(cell).toContainText(title)
  await expect(cell).toBeDisabled()
  fail = false
  await retry.click()
  await page.locator('[data-date="2027-01-16"]').click()
  await page.locator('#day-title').fill('My unsaved draft')
  fail = true
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  const modal = page.getByTestId('day-edit-modal')
  await expect(modal.getByRole('alert')).toBeVisible()
  await expect(page.getByTestId('day-save-btn')).toBeDisabled()
  fail = false
  title = 'Updated concert'
  await modal.getByTestId('schedule-refresh').click()
  await expect(cell).toContainText(title)
  await expect(page.locator('#day-title')).toHaveValue('My unsaved draft')
  await expect(page.getByTestId('day-save-btn')).toBeEnabled()
})

test('tab return refreshes concerts without polling or clearing a draft', async ({ page }) => {
  await mockBookingApi(page, { username: 'shaggy', role: 'BOOKING' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  let requests = 0
  await page.route('**/api/booking/concerts', route => {
    requests++
    return route.fulfill({ json: { success: true, data: [] } })
  })
  await page.clock.install()
  await page.goto('/team/booking/concerts?new=1')
  await page.locator('#bc-title').fill('Draft title')
  await page.clock.fastForward(65000)
  expect(requests).toBe(1)
  await page.evaluate(() => {
    for (const state of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
      document.dispatchEvent(new Event('visibilitychange'))
    }
  })
  await expect.poll(() => requests).toBe(2)
  await expect(page.getByTestId('concert-save-btn')).toBeEnabled()
  await expect(page.locator('#bc-title')).toHaveValue('Draft title')
})

test('overview and tour windows distinguish a failed load from an empty result', async ({ page }) => {
  await mockBookingApi(page, { username: 'shaggy', role: 'BOOKING' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  const failOnce = route => route.fulfill({ status: 503, json: { success: false } })
  await page.route('**/api/booking/concerts', failOnce, { times: 1 })
  await page.goto('/team/booking/overview')
  const alert = page.locator('.schedule-status [role="alert"]')
  await expect(alert).toBeVisible()
  await expect(page.getByTestId('overview-stats')).toHaveCount(0)
  await page.getByTestId('schedule-refresh').click()
  await expect(page.getByTestId('overview-stats')).toBeVisible()

  await page.route('**/api/booking/windows', failOnce, { times: 1 })
  await page.goto('/team/booking/windows?new=1')
  await expect(alert).toBeVisible()
  await expect(page.getByTestId('add-window-btn')).toBeDisabled()
  await expect(page.getByTestId('window-modal')).toHaveCount(0)
  await page.getByTestId('schedule-refresh').click()
  await expect(page.getByTestId('window-modal')).toBeVisible()
})

test('overlap lists confirmed shows, keeps the draft and rechecks changes from the server', async ({ page }) => {
  await mockBookingApi(page, { username: 'shaggy', role: 'BOOKING' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  const show = { id: 7, version: 0, title: 'Summer tour', city: 'Bern', date: '2028-08-16', endDate: '2028-08-18' }
  const submitted = []
  await page.route('**/api/booking/concerts', route => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: { success: true, data: [show, { ...show, id: 8, needsReview: true, title: 'Pending' }] } })
    }
    submitted.push(route.request().postDataJSON())
    if (submitted.length === 1) return route.fulfill({ status: 409, json: {
      success: false, error: { code: 'CONCERT_OVERLAP' }, data: [{ ...show, city: 'Zurich', version: 1 }]
    } })
    return route.fulfill({ json: { success: true, data: {} } })
  })
  await page.goto('/team/booking/concerts')
  await page.getByTestId('add-concert-btn').click()
  await page.locator('#bc-date').fill('2028-08-18')
  await page.locator('#bc-title').fill('Evening concert')
  await page.getByTestId('concert-save-btn').click()
  const warning = page.getByTestId('overlap-warning')
  await expect(warning).toContainText('Bern')
  await expect(warning).not.toContainText('Pending')
  await page.getByRole('button', { name: 'Go back' }).click()
  await expect(page.locator('#bc-title')).toHaveValue('Evening concert')
  expect(submitted).toHaveLength(0)
  await page.getByTestId('concert-save-btn').click()
  await page.getByTestId('confirm-overlap').click()
  await expect(warning).toContainText('Zurich')
  await page.getByTestId('confirm-overlap').click()
  await expect(page.getByTestId('concert-modal')).toHaveCount(0)
  expect(submitted.map(form => form.acknowledged[0].version)).toEqual([0, 1])
})

test('range shows exclusions and stops on a concurrent change before saving', async ({ page }) => {
  await mockBookingApi(page, { username: 'shaggy', role: 'BOOKING' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  const days = Array.from({ length: 15 }, (_, i) => ({
    date: '2027-08-' + String(i + 1).padStart(2, '0'),
    status: i < 2 ? 'Fixed' : i === 2 ? 'Hold' : 'Not specified',
    version: null
  }))
  const updates = []
  await page.route('**/api/booking/days/range/preview', route =>
    route.fulfill({ json: { success: true, data: days } }))
  await page.route('**/api/booking/days/range', route => {
    updates.push(route.request().postDataJSON())
    if (updates.length === 1) {
      days[4].status = 'Blocked'
      return route.fulfill({ status: 409, json: { success: false, data: days, error: { code: 'VERSION_CONFLICT' } } })
    }
    return route.fulfill({ json: { success: true, data: 11 } })
  })
  await page.goto('/team/booking/calendar')
  await page.getByRole('button', { name: '한국어', exact: true }).click()
  await page.getByTestId('range-open').click()
  await expect(page.getByTestId('range-modal')).toContainText('미정인 날만')
  await page.locator('#range-from').fill('2027-08-01')
  await page.locator('#range-to').fill('2027-08-15')
  await page.getByTestId('range-submit').click()
  const summary = page.getByTestId('range-summary')
  await expect(summary).toContainText('12 / 15')
  await expect(summary).toContainText('2027-08-03')
  expect(updates).toHaveLength(0)
  await page.getByTestId('range-submit').click()
  await expect(summary).toContainText('11 / 15')
  await expect(summary.getByRole('alert')).toContainText('2027-08-05')
  await page.getByTestId('range-submit').click()
  await expect(page.getByTestId('range-modal')).toHaveCount(0)
  expect(updates[1].preview[4].status).toBe('Blocked')
  await expect(page.getByTestId('cal-heading')).toHaveText('2027-08')
})

test('inbox reads only the selected alert and opens the right calendar date', async ({ page }) => {
  await mockBookingApi(page, { username: 'shaggy', role: 'BOOKING' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  const reads = []
  const item = { id: 9, kind: 'AVAILABILITY', status: 'Open', startDate: '2028-02-29', endDate: '2028-03-10',
    changedDays: 8, author: 'Linus', occurredAt: '2027-01-01T09:00:00Z' }
  await page.route('**/api/booking/notifications**', route => {
    if (route.request().method() === 'PUT') {
      reads.push(route.request().url())
      return route.fulfill({ json: { success: true } })
    }
    return route.fulfill({ json: { success: true, data: { unread: 2 - reads.length,
      items: [{ ...item, seen: reads.length > 0 }, { ...item, id: 7, kind: 'DELETED', title: 'Afternoon show', seen: reads.length > 1 }] } } })
  })
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/team/booking/overview')
  await page.getByTestId('inbox-toggle').click()
  const panel = page.getByTestId('inbox-panel')
  await expect(panel).toContainText('Linus')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await panel.getByText('Availability updated').click()
  await expect(page.getByTestId('cal-heading')).toHaveText('2028-02')
  await expect(page.locator('[data-date="2028-02-29"]')).toHaveClass(/notice-date/)
  expect(reads[0]).toContain('/9/read?all=false')
  await page.getByTestId('inbox-toggle').click()
  await page.getByTestId('read-all').click()
  await expect(page.getByTestId('read-all')).toHaveCount(0)
  expect(reads[1]).toContain('/9/read?all=true')
  await panel.getByText(/Afternoon show/).click()
  await expect(panel).toBeVisible()
  await page.getByTestId('inbox-toggle').click()
  await page.getByRole('button', { name: 'DE', exact: true }).click()
  await page.getByTestId('inbox-toggle').click()
  await expect(panel).toContainText('Konzert gelöscht')
})
