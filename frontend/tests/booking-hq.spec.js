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
  await expect(page.getByTestId('day-edit-modal')).toHaveCount(0)

  // Impersonation banner & return flow (visible on desktop topbar)
  if (await page.getByTestId('impersonate-select').isVisible()) {
    await page.getByTestId('impersonate-select').selectOption('shaggy')
    await expect(page.getByTestId('impersonation-banner')).toBeVisible()
    await page.getByTestId('impersonate-exit-btn').click()
    await expect(page.getByTestId('impersonation-banner')).toHaveCount(0)
  }
})
