import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useAppStore } from '../stores/useAppStore'

export const useBookingStore = defineStore('booking', () => {
  const appStore = useAppStore()
  const toastMessage = ref('')
  let toastTimer = null

  const currentUser = computed(() => appStore.user || {})
  const role = computed(() => currentUser.value?.role || 'BOOKING')
  const isSuperAdmin = computed(() => role.value === 'SUPER_ADMIN')
  const isAdminOrAbove = computed(() => role.value === 'SUPER_ADMIN' || role.value === 'ADMIN')
  const isBookingOnly = computed(() => role.value === 'BOOKING')
  const isImpersonating = computed(() => Boolean(currentUser.value?.impersonating))
  const actorUsername = computed(() => currentUser.value?.actorUsername || currentUser.value?.username || '')

  function showToast(msg) {
    toastMessage.value = msg
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      toastMessage.value = ''
    }, 3500)
  }

  return {
    toastMessage,
    currentUser,
    role,
    isSuperAdmin,
    isAdminOrAbove,
    isBookingOnly,
    isImpersonating,
    actorUsername,
    showToast
  }
})
