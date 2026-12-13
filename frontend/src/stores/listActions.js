import { ref } from 'vue'
import { reportStaleList, clearStaleList } from '../composables/useAdminRequestStatus'

export function createListActions() {
  const isLoading = ref(false)
  const error = ref(null)
  const setLoading = value => { isLoading.value = value }
  const setError = value => { error.value = value }
  const clearError = () => setError(null)
  let pending = 0

  async function run(task, failure) {
    pending++
    setLoading(true)
    clearError()
    try {
      return await task()
    } catch (err) {
      setError(failure)
      throw err
    } finally {
      setLoading(--pending > 0)
    }
  }

  function list(label, read, apply) {
    let generation = 0
    async function fetch() {
      const current = ++generation
      const rows = await read()
      if (current === generation) {
        apply(rows)
        clearStaleList(label)
      }
    }

    async function load(afterWrite = false) {
      const current = generation + 1
      try {
        await run(fetch, label + ' 목록을 불러오지 못했습니다.')
      } catch {
        if (afterWrite && generation === current) reportStaleList(label, () => load(true))
      }
    }

    function change(action, write) {
      return async (...args) => {
        const result = await run(() => write(...args), label + ' ' + action + '에 실패했습니다.')
        // A committed mutation must never be retried to recover a failed GET.
        await load(true)
        return result
      }
    }
    return { fetch, load: () => load(), change }
  }
  return { state: { isLoading, error, setLoading, setError, clearError }, list, run }
}
