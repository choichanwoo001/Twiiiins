import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Contacts from '../../src/booking/views/BookingContacts.vue'
import Venues from '../../src/booking/views/BookingVenues.vue'
import Wishes from '../../src/booking/views/BookingWishes.vue'
import api from '../../src/api/axios'

vi.mock('../../src/api/axios', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }
}))
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ replace: vi.fn() })
}))

let page
afterEach(() => {
  page?.unmount()
  vi.resetAllMocks()
})

const cases = [
  ['contacts', Contacts, 'organization', { person: '', reference: '' }],
  ['venues', Venues, 'name', { yearLabel: '', previousDate: '' }],
  ['wishes', Wishes, 'name', { priority: 'Medium', contacted: false, booked: false }],
  ['leads', Wishes, 'name', { dates: '', followup: '' }]
]

function conflict(latest) {
  return { response: { status: 409, data: { data: latest } } }
}

describe.each(cases)('%s editor', (resource, view, field, defaults) => {
  const path = '/booking/' + resource
  const original = { id: 5, version: 0, [field]: 'Original', externalId: 'import-5' }
  const latest = { ...original, version: 1, [field]: 'Server' }
  async function openPage() {
    api.get.mockImplementation(async url => ({ data: { data: url === path ? [original] : [] } }))
    page = mount(view, { global: { plugins: [createPinia()] } })
    await flushPromises()
    if (resource === 'leads') await page.get('.bhq-tab:last-child').trigger('click')
  }

  async function switchToNewDraft() {
    await page.get('.bhq-close-btn').trigger('click')
    await page.get('.bhq-head-actions button').trigger('click')
    await page.get('input[required]').setValue('Next draft')
  }

  it('uses fresh defaults and reloads after creating a record', async () => {
    await openPage()
    await page.get('.bhq-head-actions button').trigger('click')
    await page.get('input[required]').setValue('New')
    api.get.mockClear()
    await page.get('form').trigger('submit')
    await flushPromises()
    expect(api.post).toHaveBeenCalledWith(path,
      expect.objectContaining({ ...defaults, [field]: 'New', version: null }), expect.anything())
    expect(api.get).toHaveBeenCalledWith(path, expect.anything())
    expect(page.find('form').exists()).toBe(false)
  })

  it('keeps the draft on update conflict and retries deletion with the chosen version', async () => {
    await openPage()
    await page.get('.bhq-btn-sm').trigger('click')
    await page.get('input[required]').setValue('My draft')
    api.put.mockRejectedValueOnce(conflict(latest))
    await page.get('form').trigger('submit')
    await flushPromises()
    expect(api.put).toHaveBeenCalledWith(path + '/5', { ...original, [field]: 'My draft' }, expect.anything())
    expect(page.get('input[required]').element.value).toBe('My draft')
    await page.get('[data-testid="conflict-load-latest-btn"]').trigger('click')
    expect(page.get('input[required]').element.value).toBe('Server')
    api.delete.mockRejectedValueOnce(conflict({ ...latest, version: 2 }))
    await page.get('.bhq-btn-danger').trigger('click')
    await flushPromises()
    expect(api.delete).toHaveBeenCalledWith(path + '/5', expect.objectContaining({ params: { version: 1 } }))
    api.delete.mockRejectedValueOnce(new Error('offline'))
    await page.get('.bhq-btn-danger').trigger('click')
    await flushPromises()
    await page.get('[data-testid="conflict-load-latest-btn"]').trigger('click')
    await page.get('.bhq-btn-danger').trigger('click')
    await flushPromises()
    expect(api.delete).toHaveBeenLastCalledWith(path + '/5', expect.objectContaining({ params: { version: 2 } }))
    expect(page.find('form').exists()).toBe(false)
  })

  it('ignores a conflict from a dismissed edit while creating another record', async () => {
    await openPage()
    await page.get('.bhq-btn-sm').trigger('click')
    let reject
    api.put.mockReturnValueOnce(new Promise((_, fail) => { reject = fail }))
    await page.get('form').trigger('submit')
    await switchToNewDraft()
    reject(conflict(latest))
    await flushPromises()
    expect(page.find('[data-testid="conflict-banner"]').exists()).toBe(false)
    expect(page.get('input[required]').element.value).toBe('Next draft')
  })

  it('submits once and refreshes a completed edit without closing the next draft', async () => {
    await openPage()
    await page.get('.bhq-btn-sm').trigger('click')
    let finish
    api.put.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    api.get.mockClear()
    await page.get('form').trigger('submit')
    await page.get('form').trigger('submit')
    expect(api.put).toHaveBeenCalledTimes(1)
    expect(page.get('.bhq-btn-danger').element.disabled).toBe(true)
    await switchToNewDraft()
    finish()
    await flushPromises()
    expect(api.get).toHaveBeenCalledWith(path, expect.anything())
    expect(page.get('input[required]').element.value).toBe('Next draft')
    expect(page.get('[type="submit"]').element.disabled).toBe(false)
  })
})

it('keeps both lists current when the first refresh finishes last', async () => {
  let finish
  api.get.mockResolvedValue({ data: { data: [] } })
  page = mount(Wishes, { global: { plugins: [createPinia()] } })
  await flushPromises()
  api.get.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  await page.get('[data-testid="add-wish-btn"]').trigger('click')
  await page.get('input[required]').setValue('First wish')
  await page.get('form').trigger('submit')
  await page.get('.bhq-close-btn').trigger('click')
  await page.get('.bhq-tab:last-child').trigger('click')
  await page.get('[data-testid="add-lead-btn"]').trigger('click')
  await page.get('input[required]').setValue('New festival')
  api.get.mockImplementation(async url => ({
    data: { data: [{ id: 1, name: url.endsWith('/leads') ? 'New festival' : 'First wish' }] }
  }))
  await page.get('form').trigger('submit')
  await flushPromises()
  finish({ data: { data: [] } })
  await flushPromises()
  expect(page.get('tbody').text()).toContain('New festival')
  await page.get('.bhq-tab:first-child').trigger('click')
  expect(page.get('tbody').text()).toContain('First wish')
})
