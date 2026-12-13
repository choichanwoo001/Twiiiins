import { ref } from 'vue'
import { readSchedule } from './useScheduleRefresh'

export function useScheduleConflict() {
  const conflict = ref(null)

  async function lookup() {
    const current = conflict.value
    if (!current) return
    current.state = 'checking'
    const { resource, key } = current
    const day = resource === 'days'
    try {
      const rows = await readSchedule(resource, day ? { from: key, to: key } : undefined)
      const field = day ? 'date' : 'id'
      if (rows.some(row => row?.[field] == null || row.version == null)) throw new Error('Invalid row')
      current.latest = rows.find(row => row[field] === key)
      current.state = current.latest ? 'latest' : 'missing'
    } catch {
      current.state = 'unavailable'
    }
  }

  async function handleConflict(err, resource, key) {
    const { status, data } = err.response || {}
    const code = data?.error?.code
    if (key == null || !(status === 404 || (status === 409 && (!code || code === 'VERSION_CONFLICT')))) {
      return false
    }
    const latest = data?.data
    const field = resource === 'days' ? 'date' : 'id'
    conflict.value = { resource, key, state: 'latest', latest }
    if (latest?.[field] !== key || latest.version == null) await lookup()
    return true
  }

  return { conflict, handleConflict, lookup }
}
