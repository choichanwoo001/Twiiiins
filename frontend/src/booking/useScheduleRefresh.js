import { computed, inject, onMounted, onUnmounted, provide, ref, watch } from 'vue'
import apiClient from '../api/axios'

const refreshKey = Symbol('scheduleRefresh')

export function useRefreshStatus() {
  return inject(refreshKey)
}

export async function readSchedule(resource, params) {
  const { data } = await apiClient.get('/booking/' + resource, { params, handleErrorLocally: true })
  const result = data?.data
  const valid = resource === 'overview'
    ? result && typeof result === 'object' && !Array.isArray(result)
    : Array.isArray(result)
  if (!valid || data.success === false) throw new Error('Invalid schedule response')
  return result
}

export function useScheduleRefresh(fetchSnapshot, year) {
  const snapshot = ref(null)
  const lastUpdated = ref(null)
  const loading = ref(true)
  const failed = ref(false)
  const locked = computed(() => loading.value || failed.value)
  let requestId = 0

  async function refresh() {
    const id = ++requestId
    loading.value = true
    try {
      const next = await fetchSnapshot()
      // An earlier request may finish after a year change or a save.
      if (id !== requestId) return
      snapshot.value = next
      lastUpdated.value = new Date()
      failed.value = false
    } catch {
      if (id === requestId) failed.value = true
    } finally {
      if (id === requestId) loading.value = false
    }
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'visible') refresh()
  }

  if (year) watch(year, () => {
    // Never display another year's data under the new heading.
    snapshot.value = null
    lastUpdated.value = null
    failed.value = false
    refresh()
  })

  onMounted(() => {
    document.addEventListener('visibilitychange', onVisibilityChange)
    refresh()
  })
  onUnmounted(() => {
    requestId++
    document.removeEventListener('visibilitychange', onVisibilityChange)
  })

  const state = { snapshot, lastUpdated, loading, failed, locked, refresh }
  provide(refreshKey, state)
  return state
}
