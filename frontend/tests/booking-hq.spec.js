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
            overview.topWishes = []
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
  await expect(page.getByTestId('overview-top-wishes')).toHaveCount(0)
  await expect(page.getByTestId('insights-panel').getByText('No performances recorded yet.')).toHaveCount(1)
  await expect(page.getByTestId('switch-to-admin-btn')).toHaveCount(0)

  // Direct URL to forbidden admin-only route redirects back to overview
  await page.goto('/team/booking/wishes')
  await expect(page).toHaveURL(/\/team\/booking\/overview$/)

  // 320px ultra-narrow mobile check: zero horizontal overflow
  await page.setViewportSize({ width: 320, height: 640 })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('wish windows are searchable by source year without changing the saved text', async ({ page }) => {
  await mockBookingApi(page, { username: 'dowon', role: 'ADMIN' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  const wish = { id: 91, externalId: 'w-2', name: 'Summer show', priority: 'High', windowLabel: '12 Jun' }
  await page.route('**/api/booking/wishes', route => route.fulfill({ json: { success: true, data: [
    wish, { id: 2, name: 'Other show', windowLabel: '12 Jun' }
  ] } }))
  await page.goto('/team/booking/wishes')
  const rows = page.locator('.bhq-table tbody tr')
  await expect(rows).toHaveCount(2)
  await page.locator('.bhq-filterbar input').fill('2027')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('2027 · 12 Jun')
  await rows.getByRole('button').click()
  await expect(page.locator('#wish-window')).toHaveValue('12 Jun')
  const saving = page.waitForRequest(req => req.url().endsWith('/api/booking/wishes/91') && req.method() === 'PUT')
  await page.locator('.bhq-modal button[type="submit"]').click()
  expect((await saving).postDataJSON().windowLabel).toBe('12 Jun')
})

test('private record shortcuts open the correct form and keep drafts during a conflict', async ({ page }) => {
  await mockBookingApi(page, { username: 'dowon', role: 'ADMIN' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  await page.setViewportSize({ width: 320, height: 690 })
  for (const [url, field] of [
    ['contacts?new=1', 'organization'], ['venues?new=1', 'name'],
    ['wishes?new=wish', 'name'], ['wishes?new=lead', 'name']
  ]) {
    await page.goto('/team/booking/' + url)
    const dialog = page.getByRole('dialog')
    await expect(dialog.locator('input[required]')).toBeVisible()
    expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await dialog.locator('input[required]').fill('Test entry')
    const resource = url.endsWith('=lead') ? 'leads' : url.split('?')[0]
    const post = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/api/booking/' + resource))
    await dialog.locator('[type="submit"]').click()
    expect((await post).postDataJSON()).toMatchObject({ [field]: 'Test entry', version: null })
    await expect(dialog).toHaveCount(0)
  }
  const contact = { id: 42, version: 0, organization: 'Venue' }
  await page.route('**/api/booking/contacts', route => route.fulfill({ json: { data: [contact] } }))
  await page.route('**/api/booking/contacts/42', route => route.fulfill({
    status: 409, json: { success: false, data: { ...contact, organization: 'Updated', version: 1 } }
  }))
  await page.goto('/team/booking/contacts')
  await page.getByTestId('contacts-grid').getByRole('button').click()
  const organization = page.locator('input[required]')
  await organization.fill('My draft')
  await page.getByRole('dialog').locator('[type="submit"]').click()
  await expect(page.getByTestId('conflict-banner')).toBeVisible()
  await expect(organization).toHaveValue('My draft')
  await page.getByTestId('conflict-load-latest-btn').click()
  await expect(organization).toHaveValue('Updated')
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

test('restore waits for explicit server preview and confirms only the checked file', async ({ page }) => {
  const api = mockBookingApi(page, { username: 'chanwoo', role: 'SUPER_ADMIN', actorUsername: 'chanwoo', impersonating: false })
  await api.attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))

  const previews = []
  const restores = []
  const counts = { days: 2, history: 0, wishes: 0, leads: 0, venues: 0, contacts: 0, windows: 0 }
  await page.route('**/api/booking/restore/preview', route => {
    previews.push(route.request().postData())
    if (previews.length === 2) return route.fulfill({ status: 400, json: { error: { message: 'Invalid row' } } })
    if (previews.length === 3) {
      const { windows, ...otherCounts } = counts
      return route.fulfill({ json: { success: true, data: { ...otherCounts, wrongKey: windows } } })
    }
    return route.fulfill({ json: { success: true, data: counts } })
  })
  await page.route('**/api/booking/restore', route => {
    restores.push(route.request().postData())
    return route.fulfill({ json: { success: true, data: { counts } } })
  })
  await page.goto('/team/booking/data')
  const unspecifiedDay = { status: 'Not specified', availability: '  NOT SPECIFIED  ' }
  const backup = {
    days: [
      { date: '2027-05-23', status: 'Fixed' },
      { date: '2027-05-23', status: 'Hold' },
      { date: '2027-05-27', notes: '   ' },
      { date: '2027-05-24', ...unspecifiedDay },
      { date: '2027-05-25', ...unspecifiedDay, notes: 'Keep this note' },
      { date: '2027-05-26', status: 'Not specified', availability: '' }
    ],
    history: [], wishes: [], leads: [], venues: [], contacts: [], windows: []
  }
  const select = text => page.getByTestId('restore-file-input').setInputFiles({
    name: 'seed-data.json', mimeType: 'application/json', buffer: Buffer.from(text)
  })
  const preview = page.getByTestId('restore-preview-btn')
  const confirm = page.getByTestId('restore-confirm-btn')
  await select(JSON.stringify(backup))
  await expect(preview).toBeEnabled()
  expect(previews).toHaveLength(0)
  await expect(confirm).toHaveCount(0)
  await preview.click()
  const box = page.getByTestId('restore-preview-box')
  await expect(box.getByText('Calendar dates: 2', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'DE', exact: true }).click()
  await expect(box.getByText('Kalenderdaten: 2', { exact: true })).toBeVisible()
  await select('{}')
  await expect(confirm).toHaveCount(0)
  await preview.click()
  const alert = page.getByTestId('restore-panel').getByRole('alert')
  await expect(alert).toContainText('Ungültige Sicherung')
  await page.getByRole('button', { name: '한국어' }).click()
  await expect(alert).toContainText('올바른 백업 파일이 아니에요')
  await expect(confirm).toHaveCount(0)
  const replacement = JSON.stringify({ ...backup, version: 2 })
  await select(replacement)
  await preview.click()
  await expect(alert).toContainText('백업 검증 또는 복원에 실패')
  await expect(confirm).toHaveCount(0)
  await preview.click()
  await expect(box.getByText('가용 달력: 2', { exact: true })).toBeVisible()
  await expect(confirm).toBeVisible()
  expect(restores).toHaveLength(0)
  await confirm.click()
  await expect(confirm).toHaveCount(0)
  expect(previews).toEqual([JSON.stringify(backup), '{}', replacement, replacement])
  expect(restores).toEqual([replacement])
})

test('SUPER_ADMIN navigates 2028-02-29 leap calendar, resolves 409 conflict, switches EN/DE/KO, and uses impersonation banner', async ({ page }) => {
  const api = mockBookingApi(page, { username: 'chanwoo', role: 'SUPER_ADMIN', actorUsername: 'chanwoo', impersonating: false })
  await api.attach()

  await page.addInitScript(() => {
    localStorage.setItem('token', 'mock-booking-token')
  })

  await page.goto('/team/booking/overview')
  await expect(page.getByTestId('overview-top-wishes')).toBeVisible()
  await expect(page.locator('.bhq-stats-grid')).toHaveCount(1)
  await expect(page.getByTestId('schedule-refresh')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /« 2026|2028 »/ })).toHaveCount(0)

  // Switch language to Korean and verify UI updates
  await page.getByRole('button', { name: '한국어' }).click()
  await expect(page.locator('h1')).toHaveAccessibleName('모든 공연을 한곳에서.')

  // Open Calendar and navigate to 2028-02 (leap year)
  await page.goto('/team/booking/calendar')
  await page.getByTestId('cal-year').selectOption('2028')
  await page.getByTestId('cal-next-month').click()
  await expect(page.getByTestId('cal-heading')).toHaveAttribute('data-month', '2028-02')
  await expect(page.getByTestId('cal-heading')).toHaveText('2월')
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

test('a member can connect and disconnect their own Google Calendar', async ({ page }) => {
  await mockBookingApi(page, { username: 'shaggy', role: 'BOOKING' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  let configured = false
  let connected = false
  await page.route('**/api/booking/google-calendar**', async route => {
    const req = route.request()
    let data = { configured, connected, email: connected ? 'member@example.org' : null, syncedAt: '2026-12-12T12:00:00Z' }
    if (req.url().endsWith('/authorize')) data = { url: 'https://accounts.google.com/o/oauth2/v2/auth?state=mock' }
    if (req.url().endsWith('/connect')) {
      expect(req.headers().authorization).toBe('Bearer mock-booking-token')
      expect(req.postDataJSON()).toEqual({ code: 'mock-code', state: 'mock' })
      connected = true
      data = { connected }
    }
    if (req.method() === 'DELETE') {
      connected = false
      data = { revoked: true }
    }
    await route.fulfill({ json: { success: true, data } })
  })
  await page.route('https://accounts.google.com/**', route => route.fulfill({
    status: 302, headers: { location: new URL('/google-calendar-callback.html?code=mock-code&state=mock', page.url()).href }
  }))
  await page.goto('/team/booking/calendar')
  await page.getByTestId('google-calendar').click()
  const panel = page.getByRole('dialog')
  await expect(panel).toContainText('not configured')
  await expect(page.getByTestId('google-connect')).toHaveCount(0)
  await page.keyboard.press('Escape')
  configured = true
  await page.getByTestId('google-calendar').click()
  await page.getByTestId('google-connect').click()
  await expect(panel).toContainText('member@example.org')
  await expect(page).toHaveURL(/\/team\/booking\/calendar$/)
  await page.setViewportSize({ width: 320, height: 690 })
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  page.once('dialog', dialog => dialog.accept())
  await page.getByTestId('google-disconnect').click()
  await expect(panel).toContainText('Disconnected')
  expect(connected).toBe(false)
})

test('calendar focuses on shows and unlinked fixed dates while keeping availability editable', async ({ page }) => {
  await mockBookingApi(page, { username: 'shaggy', role: 'BOOKING' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  const days = [
    { date: '2027-01-02', title: 'No fixed gig', notes: 'Confirm travel', status: 'Blocked' },
    { date: '2027-01-03', status: 'Open' },
    { date: '2027-01-04', title: 'Standalone', status: 'Fixed' },
    { date: '2027-01-05', title: 'Linked day', status: 'Fixed' }
  ]
  await page.route('**/api/booking/days?*', route => route.fulfill({ json: { success: true, data: days } }))
  await page.route('**/api/booking/concerts', route => route.fulfill({ json: { success: true, data: [
    { id: 1, date: '2027-01-05', endDate: '2027-01-06', title: 'Winter show' },
    { id: 2, date: '2027-01-06', title: 'Encore' }
  ] } }))
  await page.goto('/team/booking/calendar')
  await page.getByRole('button', { name: '한국어', exact: true }).click()
  const toggle = page.getByTestId('cal-availability')
  const blocked = page.locator('[data-date="2027-01-02"]')
  const summary = page.getByTestId('cal-month-summary')
  await expect(toggle).not.toBeChecked()
  await expect(blocked).toHaveText('2')
  await expect(summary).not.toContainText('No fixed gig')
  await expect(summary).toContainText('Standalone')
  await expect(page.locator('[data-date="2027-01-04"]')).toContainText('Standalone')
  await expect(page.locator('[data-date="2027-01-05"]')).toContainText('Winter show')
  await expect(page.locator('[data-date="2027-01-06"]')).toHaveAccessibleName(/공연 2건.*Winter show.*Encore/)
  await blocked.click()
  await expect(page.locator('#day-status')).toHaveValue('Blocked')
  await expect(page.locator('#day-notes')).toHaveValue('Confirm travel')
  await expect(page.getByTestId('day-edit-modal')).toContainText('새 공연을 받지')
  await page.locator('.bhq-modal-head button').click()
  await toggle.check()
  await expect(blocked).toContainText('섭외 불가')
  await expect(blocked).not.toContainText('No fixed gig')
  await expect(page.locator('[data-date="2027-01-03"]')).toContainText('가능')
  await expect(summary).not.toContainText('Linked day')
  await page.getByTestId('cal-view-list').click()
  await expect(page.locator('.bhq-table')).toContainText('No fixed gig')
  await toggle.uncheck()
  await expect(page.locator('.bhq-table')).not.toContainText('No fixed gig')
  await expect(page.locator('.bhq-table tbody tr')).toHaveCount(3)
})

test('a delayed day save keeps the next date’s draft open', async ({ page }) => {
  await mockBookingApi(page, { username: 'shaggy', role: 'BOOKING' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  let release
  const pending = new Promise(resolve => { release = resolve })
  const path = '/api/booking/days/2027-01-09'
  await page.route('**' + path, async route => {
    await pending
    await route.fallback()
  })
  await page.goto('/team/booking/calendar')
  const first = page.locator('[data-date="2027-01-09"]')
  await first.click()
  await page.locator('#day-status').selectOption('Hold')
  await page.locator('#day-title').fill('Soundcheck')
  const saving = page.waitForRequest(req => req.method() === 'PUT' && req.url().endsWith(path))
  await page.getByTestId('day-save-btn').click()
  await saving
  try {
    await page.getByTestId('day-edit-modal').locator('.bhq-close-btn').click()
    await page.locator('[data-date="2027-01-10"]').click()
    await page.locator('#day-title').fill('Travel draft')
  } finally {
    release()
  }
  await expect(first).toContainText('Soundcheck')
  await expect(page.getByTestId('day-save-btn')).toBeEnabled()
  await expect(page.locator('#day-title')).toHaveValue('Travel draft')
})

test('calendar retries a conflicting day deletion with the latest version', async ({ page }) => {
  await mockBookingApi(page, { username: 'shaggy', role: 'BOOKING' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  const date = '2027-01-09'
  let days = [{ date, title: 'Rehearsal', status: 'Hold', version: 0 }]
  const versions = []
  await page.route('**/api/booking/days?*', route => route.fulfill({ json: { success: true, data: days } }))
  await page.route('**/api/booking/days/' + date + '**', route => {
    const req = route.request()
    expect(req.method()).toBe('DELETE')
    versions.push(new URL(req.url()).searchParams.get('version'))
    if (versions.length === 1) {
      days = [{ ...days[0], version: 1, title: 'Updated rehearsal' }]
      return route.fulfill({ status: 409, json: { success: false, data: days[0] } })
    }
    days = []
    return route.fulfill({ json: { success: true, data: null } })
  })
  await page.goto('/team/booking/calendar?availability=1')
  const cell = page.locator('[data-date="' + date + '"]')
  await expect(cell).toContainText('Rehearsal')
  await cell.click()
  await page.getByTestId('day-clear-btn').click()
  await page.getByTestId('conflict-load-latest-btn').click()
  await expect(page.locator('#day-title')).toHaveValue('Updated rehearsal')
  await page.getByTestId('day-clear-btn').click()
  await expect(page.getByTestId('day-edit-modal')).toHaveCount(0)
  await expect(cell).toBeEnabled()
  await expect(cell).toHaveText('9')
  expect(versions).toEqual(['0', '1'])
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
  await expect(page.getByTestId('cal-heading')).toHaveAttribute('data-month', '2027-08')
  await expect(page.getByTestId('cal-availability')).toBeChecked()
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
  await expect(page.getByTestId('cal-heading')).toHaveAttribute('data-month', '2028-02')
  await expect(page.locator('[data-date="2028-02-29"]')).toHaveClass(/notice-date/)
  await expect(page.getByTestId('cal-availability')).toBeChecked()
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

test('overview keeps long concert names, locations and edit links inside the agenda panel', async ({ page, isMobile }) => {
  await mockBookingApi(page, { username: 'demo', role: 'ADMIN' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  const show = {
    id: 12, date: '2027-12-19', title: 'Winter Festival / International Concert Series',
    city: 'LongLocationWithoutSpaces'.repeat(2)
  }
  await page.route('**/api/booking/overview?*', route => route.fulfill({
    json: { success: true, data: { upcomingConcerts: [show], openDays: 0, totalConcerts: 1 } }
  }))
  await page.goto('/team/booking/overview')
  const item = page.locator('.bhq-agenda-item')
  await expect(item.locator('.bhq-agenda-text strong')).toHaveText(show.title)
  await expect(item.getByRole('link')).toHaveAttribute('href', '/team/booking/concerts?edit=12')
  await page.evaluate(() => document.fonts.ready)
  for (const width of isMobile ? [390, 320] : [1320, 1161]) {
    await page.setViewportSize({ width, height: 900 })
    const fits = await item.evaluate(row => {
      const panel = row.closest('.bhq-panel')
      const elements = [panel, row, ...row.querySelectorAll('.bhq-agenda-text > *')]
      return elements.every(el => el.scrollWidth <= el.clientWidth + 1) &&
        row.querySelector('a').getBoundingClientRect().right <= panel.getBoundingClientRect().right
    })
    expect(fits, `Agenda content at ${width}px`).toBe(true)
  }
})

test('Booking HQ matches the archive layout and keeps role-specific actions reachable', async ({ page, isMobile }) => {
  await mockBookingApi(page, { username: 'demo', role: 'ADMIN' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  const concerts = [
    { id: 1, date: '2024-11-07', title: 'November show', kind: 'TWIIIINS' },
    { id: 2, date: '2024-11-10', title: 'Theatre date', kind: 'Theatre' },
    { id: 3, date: '2024-11-19', title: 'Unverified', needsReview: true }
  ]
  await page.route('**/api/booking/concerts', route => route.fulfill({ json: { success: true, data: concerts } }))
  await page.goto('/team/booking/overview')
  const hero = page.getByTestId('overview-hero')
  await expect(hero.getByRole('heading', { level: 1 })).toHaveAccessibleName('EVERY SHOW. ONE PLACE.')
  await expect(hero.getByRole('link', { name: /View calendar/ })).toHaveAttribute('href', '/team/booking/calendar')
  await expect(hero.getByRole('link', { name: /Add a show/ })).toHaveAttribute('href', '/team/booking/concerts?new=1')
  await expect(hero.locator('p')).toHaveCount(0)
  await expect(page.getByTestId('overview-stats')).toBeVisible()
  await expect(page.locator('.bhq-year-bar-row').filter({ hasText: '2024' })).toContainText('1 show')
  await expect(page.locator('.bhq-topbar')).toHaveCSS('height', isMobile ? '115px' : '70px')
  await expect(page.locator('.bhq-hero-lines i')).toHaveCount(4)
  const insights = page.getByTestId('insights-panel')
  await expect(insights.locator('h3')).toHaveCount(3)
  await expect(insights.locator('h2')).toHaveText('Show history insights')
  await page.getByTestId('insights-year-select').selectOption('2024')
  await expect(insights.locator('h2')).toContainText('1 show')
  const stats = page.getByTestId('overview-stats')
  await expect(stats.locator('.bhq-stat-card > span + strong')).toHaveCount(4)
  await expect(stats.locator('.bhq-stat-card > *')).toHaveCount(8)
  expect(await stats.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(isMobile ? 2 : 4)
  if (isMobile) {
    await expect(page.locator('.bhq-sidebar')).toBeHidden()
    await expect(page.locator('.bhq-mobile-nav-btn')).toHaveCount(5)
    await page.locator('.bhq-mobile-nav-btn').last().click()
    await page.locator('.bhq-mobile-drawer').getByText('Schedule alerts').click()
  } else {
    await expect(page.locator('.bhq-sidebar')).toHaveCSS('width', '238px')
    await page.locator('.bhq-sidebar').getByText('Schedule alerts').click()
  }
  await expect(page.getByTestId('inbox-panel')).toContainText('No schedule alerts yet.')
  await page.getByTestId('inbox-toggle').click()
  await page.getByTestId('quick-add-btn').click()
  await page.getByTestId('quick-add-menu').getByText('Add concert').click()
  await expect(page.getByTestId('concert-modal')).toBeVisible()
  await page.getByTestId('concert-modal').getByRole('button', { name: 'Close', exact: true }).click()
  await page.goto('/team/booking/calendar?day=2024-11-07')
  await expect(page.getByTestId('cal-heading')).toHaveText('November')
  await expect(page.getByTestId('cal-year')).toHaveValue('2024')
  const cell = page.locator('[data-date="2024-11-07"]')
  await expect(cell).toHaveAccessibleName(/November show/)
  await expect(cell.locator('.bhq-pill')).toHaveCSS('font-size', isMobile ? '0px' : '9px')
  await expect(cell).toHaveCSS('min-height', isMobile ? '74px' : '107px')
  await page.getByTestId('cal-view-list').click()
  await page.locator('.bhq-table tbody tr').filter({ hasText: 'November show' }).getByRole('button').click()
  await expect(page.locator('#bc-title')).toHaveValue('November show')
})

test('deleted day keeps the draft across a failed refetch and requires explicit new draft and save', async ({ page }) => {
  await mockBookingApi(page, { username: 'shaggy', role: 'BOOKING' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  const date = '2027-01-09'
  const writes = []
  let failLookup = true
  await page.route('**/api/booking/days?*', route => {
    if (route.request().url().includes('from=') && writes.length && failLookup) {
      failLookup = false
      return route.fulfill({ status: 503, json: { success: false } })
    }
    const data = writes.length ? [] : [{ date, title: 'Original', status: 'Hold', version: 3 }]
    return route.fulfill({ json: { success: true, data } })
  })
  await page.route('**/api/booking/days/' + date, route => {
    writes.push(route.request().postDataJSON())
    if (writes.length === 1) return route.fulfill({ status: 409, json: { success: false, error: { code: 'VERSION_CONFLICT' } } })
    return route.fulfill({ json: { success: true, data: { ...writes[1], version: 0, date } } })
  })
  await page.goto('/team/booking/calendar?availability=1')
  await page.locator('[data-date="' + date + '"]').click()
  await page.locator('#day-title').fill('Keep me')
  await page.getByTestId('day-save-btn').click()
  await page.getByTestId('conflict-load-latest-btn').click()
  await expect(page.getByTestId('day-save-btn')).toBeDisabled()
  await page.getByTestId('conflict-load-latest-btn').click()
  await expect(page.locator('#day-title')).toHaveValue('Keep me')
  expect(writes).toHaveLength(1)
  await page.getByTestId('day-save-btn').click()
  await expect(page.getByTestId('day-edit-modal')).toHaveCount(0)
  expect(writes.map(item => item.version)).toEqual([3, null])
})

test('uncertain Google calendar creation requires a member confirmation and never silently reauthorizes', async ({ page }) => {
  await mockBookingApi(page, { username: 'shaggy', role: 'BOOKING' }).attach()
  await page.addInitScript(() => localStorage.setItem('token', 'mock-booking-token'))
  let confirmations = 0
  await page.route('**/api/booking/google-calendar**', route => {
    const req = route.request()
    if (req.method() === 'POST') {
      expect(req.url()).toMatch(/confirm-creation\?version=7$/)
      confirmations++
    }
    return route.fulfill({ json: { success: true, data: { configured: true, connected: true, confirmationVersion: 7,
      failure: confirmations ? null : 'CHECK_CREATION', syncedAt: confirmations ? '2026-12-12T12:00:00Z' : null } } })
  })
  await page.goto('/team/booking/calendar')
  await page.getByTestId('google-calendar').click()
  await expect(page.getByTestId('google-connect')).toHaveCount(0)
  page.once('dialog', dialog => dialog.dismiss())
  await page.getByTestId('google-confirm-creation').click()
  expect(confirmations).toBe(0)
  page.once('dialog', dialog => dialog.accept())
  await page.getByTestId('google-confirm-creation').click()
  await expect(page.getByRole('dialog')).toContainText('Last synced')
  expect(confirmations).toBe(1)
})
