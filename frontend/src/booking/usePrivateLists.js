import { onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import apiClient from '../api/axios'

// Wishes and festival leads share a page and refresh together after either editor saves.
export function usePrivateLists(...resources) {
  const lists = Object.fromEntries(resources.map(name => [name, ref([])]))
  let requestId = 0

  async function reload() {
    const id = ++requestId
    try {
      const responses = await Promise.all(resources.map(name =>
        apiClient.get('/booking/' + name, { handleErrorLocally: true })
      ))
      if (id !== requestId) return
      resources.forEach((name, index) => {
        lists[name].value = responses[index].data?.data || []
      })
    } catch {
      if (id !== requestId) return
      for (const list of Object.values(lists)) list.value = []
    }
  }

  return { ...lists, reload }
}

// The contacts and venues directories both accept the quick-add link ?new=1.
export function useBookingDirectory(resource) {
  const route = useRoute()
  const router = useRouter()
  const editor = ref(null)
  const { [resource]: items, reload } = usePrivateLists(resource)

  onMounted(reload)
  watch([editor, () => route.query.new], ([dialog, create]) => {
    if (!dialog || create !== '1') return
    dialog.open()
    router.replace({ path: route.path })
  })
  return { items, reload, editor }
}
