<template>
  <div class="booking-hq" :lang="bookingLang" :class="{ 'has-impersonation': bookingStore.isImpersonating }">
    <!-- Top sticky impersonation banner -->
    <div v-if="bookingStore.isImpersonating" class="bhq-impersonate-banner" role="status" data-testid="impersonation-banner">
      <span>
        {{ bt('impersonateBanner') }}:
        <strong>{{ bookingStore.actorUsername }}</strong>
        {{ bt('impersonateAs') }}
        <strong>{{ bookingStore.currentUser.username }}</strong>
        ({{ bt('role' + bookingStore.role) }})
      </span>
      <button type="button" class="bhq-btn bhq-btn-primary bhq-btn-sm" @click="exitImpersonation" data-testid="impersonate-exit-btn">
        {{ bt('impersonateExit') }}
      </button>
    </div>

    <div class="bhq-shell">
      <!-- Desktop Sidebar -->
      <aside class="bhq-sidebar" aria-label="Booking HQ navigation">
        <div class="bhq-brand">
          <span class="bhq-brand-word">TWIIIINS</span>
          <small>{{ bt('brandSub') }}</small>
        </div>

        <div class="bhq-nav-label">{{ bt('navWorkspace') }}</div>
        <nav class="bhq-nav">
          <router-link to="/team/booking/overview" class="bhq-nav-link" active-class="active">
            <span class="bhq-nav-icon" aria-hidden="true">▦</span>{{ bt('navOverview') }}
          </router-link>
          <router-link to="/team/booking/calendar" class="bhq-nav-link" active-class="active">
            <span class="bhq-nav-icon" aria-hidden="true">▦</span>{{ bt('navCalendar') }}
          </router-link>
          <router-link to="/team/booking/concerts" class="bhq-nav-link" active-class="active">
            <span class="bhq-nav-icon" aria-hidden="true">♫</span>{{ bt('navConcerts') }}
          </router-link>
          <template v-if="bookingStore.isAdminOrAbove">
            <router-link to="/team/booking/wishes" class="bhq-nav-link" active-class="active">
              <span class="bhq-nav-icon" aria-hidden="true">☆</span>{{ bt('navWishes') }}
            </router-link>
            <router-link to="/team/booking/venues" class="bhq-nav-link" active-class="active">
              <span class="bhq-nav-icon" aria-hidden="true">⌂</span>{{ bt('navVenues') }}
            </router-link>
            <router-link to="/team/booking/contacts" class="bhq-nav-link" active-class="active">
              <span class="bhq-nav-icon" aria-hidden="true">♧</span>{{ bt('navContacts') }}
            </router-link>
          </template>
          <router-link to="/team/booking/windows" class="bhq-nav-link" active-class="active">
            <span class="bhq-nav-icon" aria-hidden="true">▤</span>{{ bt('navWindows') }}
          </router-link>
        </nav>

        <template v-if="bookingStore.isAdminOrAbove">
          <div class="bhq-nav-label bhq-nav-label-second">{{ bt('navSystem') }}</div>
          <nav class="bhq-nav">
            <router-link to="/team/booking/data" class="bhq-nav-link" active-class="active">
              <span class="bhq-nav-icon" aria-hidden="true">⇩</span>{{ bt('navData') }}
            </router-link>
          </nav>
        </template>

        <div class="bhq-sidebar-footer">
          <!-- SUPER_ADMIN quick impersonate dropdown -->
          <select
            v-if="bookingStore.isSuperAdmin && !bookingStore.isImpersonating && impersonateCandidates.length > 0"
            class="bhq-select"
            :aria-label="bt('impersonateLabel')"
            data-testid="impersonate-select"
            @change="handleImpersonateSelect"
          >
            <option value="">{{ bt('impersonateLabel') }}...</option>
            <option v-for="u in impersonateCandidates" :key="u.username" :value="u.username">
              {{ u.username }} ({{ u.role }})
            </option>
          </select>

          <div class="bhq-user-chip">
            <strong>{{ bookingStore.currentUser.username }}</strong>
            <span>{{ bt('role' + bookingStore.role) }}</span>
          </div>
          <button type="button" class="bhq-btn bhq-btn-sm" @click="inbox.togglePanel()">{{ bt('notifications') }}</button>
          <router-link v-if="bookingStore.isAdminOrAbove" to="/admin" class="bhq-btn bhq-btn-sm" data-testid="switch-to-admin-btn">
            {{ bt('switchToAdmin') }}
          </router-link>
          <button
            v-if="!bookingStore.isImpersonating"
            type="button"
            class="bhq-btn bhq-btn-sm"
            @click="openPasswordModal"
            data-testid="open-change-password-btn"
          >
            {{ bt('changePassword') }}
          </button>
          <button type="button" class="bhq-btn bhq-btn-sm bhq-btn-danger" @click="handleLogout" data-testid="booking-logout-btn">
            {{ bt('logout') }}
          </button>
        </div>
      </aside>

      <!-- Workspace -->
      <div class="bhq-workspace">
        <header class="bhq-topbar">
          <span class="bhq-mobile-brand">TWIIIINS <span>{{ bt('mobileStudio') }}</span></span>
          <div class="bhq-breadcrumbs">
            <span class="bhq-crumb-project">TWIIIINS / BOOKING STUDIO</span>
            <span class="bhq-crumb-sep">/</span>
            <span class="bhq-crumb-page">{{ currentSectionLabel }}</span>
          </div>

          <div class="bhq-topbar-actions">
            <div class="bhq-lang-switch" role="group" aria-label="Language">
              <button type="button" lang="en" :aria-pressed="bookingLang === 'en'" :class="{ active: bookingLang === 'en' }" @click="setBookingLang('en')">EN</button>
              <button type="button" lang="de" :aria-pressed="bookingLang === 'de'" :class="{ active: bookingLang === 'de' }" @click="setBookingLang('de')">DE</button>
              <button type="button" lang="ko" :aria-pressed="bookingLang === 'ko'" :class="{ active: bookingLang === 'ko' }" @click="setBookingLang('ko')">한국어</button>
            </div>

            <span class="bhq-topbar-year">BOOKING &amp; ARCHIVE</span>
            <div class="bhq-tools">
              <ScheduleNotifications :key="bookingStore.currentUser.username" ref="inbox" />

              <!-- Quick Add Menu (role-scoped) -->
              <div class="bhq-quick-wrap" @keydown.esc="quickMenuOpen = false" @focusout="closeQuickMenu">
                <button
                  type="button"
                  class="bhq-top-add"
                  :aria-expanded="quickMenuOpen"
                  :aria-label="bt('addNew')"
                  @click="quickMenuOpen = !quickMenuOpen"
                  data-testid="quick-add-btn"
                >
                  ＋ <span>{{ bt('addNew') }}</span>
                </button>
                <div v-if="quickMenuOpen" class="bhq-quick-menu" role="menu" data-testid="quick-add-menu">
                  <button type="button" role="menuitem" @click="quickNavigate('/team/booking/concerts', { new: '1' })">
                    ♪ {{ bt('addConcert') }}
                  </button>
                  <button type="button" role="menuitem" @click="quickNavigate('/team/booking/windows', { new: '1' })">
                    ⇢ {{ bt('addWindow') }}
                  </button>
                  <template v-if="bookingStore.isAdminOrAbove">
                    <button type="button" role="menuitem" @click="quickNavigate('/team/booking/wishes', { new: 'wish' })">
                      ★ {{ bt('addWish') }}
                    </button>
                    <button type="button" role="menuitem" @click="quickNavigate('/team/booking/wishes', { new: 'lead' })">
                      ✦ {{ bt('addLead') }}
                    </button>
                    <button type="button" role="menuitem" @click="quickNavigate('/team/booking/venues', { new: '1' })">
                      ⌂ {{ bt('addVenue') }}
                    </button>
                    <button type="button" role="menuitem" @click="quickNavigate('/team/booking/contacts', { new: '1' })">
                      ◎ {{ bt('addContact') }}
                    </button>
                  </template>
                </div>
              </div>
            </div>
          </div>
        </header>

        <section class="bhq-page">
          <router-view />
        </section>
      </div>
    </div>

    <!-- Mobile Bottom Navigation (5 tabs) -->
    <nav class="bhq-mobile-nav" aria-label="Mobile Booking HQ navigation">
      <router-link to="/team/booking/overview" class="bhq-mobile-nav-btn" active-class="active">
        <span class="bhq-mobile-nav-icon" aria-hidden="true">⌂</span>
        <span>{{ bt('navHome') }}</span>
      </router-link>
      <router-link to="/team/booking/calendar" class="bhq-mobile-nav-btn" active-class="active">
        <span class="bhq-mobile-nav-icon" aria-hidden="true">▦</span>
        <span>{{ bt('navCalendar') }}</span>
      </router-link>
      <router-link to="/team/booking/concerts" class="bhq-mobile-nav-btn" active-class="active">
        <span class="bhq-mobile-nav-icon" aria-hidden="true">♫</span>
        <span>{{ bt('navConcerts') }}</span>
      </router-link>
      <router-link
        :to="bookingStore.isAdminOrAbove ? '/team/booking/wishes' : '/team/booking/windows'"
        class="bhq-mobile-nav-btn"
        active-class="active"
      >
        <span class="bhq-mobile-nav-icon" aria-hidden="true">{{ bookingStore.isAdminOrAbove ? '☆' : '▤' }}</span>
        <span>{{ bookingStore.isAdminOrAbove ? bt('mobileWishes') : bt('navWindows') }}</span>
      </router-link>
      <button type="button" class="bhq-mobile-nav-btn" :aria-expanded="mobileDrawerOpen" :class="{ active: mobileDrawerOpen }" @click="mobileDrawerOpen = !mobileDrawerOpen">
        <span class="bhq-mobile-nav-icon" aria-hidden="true">☰</span>
        <span>{{ bookingStore.isBookingOnly ? bt('navAccount') : bt('navMore') }}</span>
      </button>
    </nav>

    <!-- Mobile More / Account Drawer -->
    <div v-if="mobileDrawerOpen" class="bhq-mobile-drawer-scrim" @click="mobileDrawerOpen = false"></div>
    <div v-if="mobileDrawerOpen" class="bhq-mobile-drawer" @keydown.esc="mobileDrawerOpen = false">
      <div class="bhq-mobile-more-head">
        <strong>{{ bt('moreTitle') }}</strong>
        <button type="button" :aria-label="bt('close')" @click="mobileDrawerOpen = false">×</button>
      </div>
      <template v-if="bookingStore.isAdminOrAbove">
        <router-link to="/team/booking/venues" class="bhq-btn" @click="mobileDrawerOpen = false"><span>⌂</span> {{ bt('navVenues') }} <i>↗</i></router-link>
        <router-link to="/team/booking/contacts" class="bhq-btn" @click="mobileDrawerOpen = false"><span>♧</span> {{ bt('navContacts') }} <i>↗</i></router-link>
        <router-link to="/team/booking/windows" class="bhq-btn" @click="mobileDrawerOpen = false"><span>▤</span> {{ bt('navWindows') }} <i>↗</i></router-link>
        <router-link to="/team/booking/data" class="bhq-btn" @click="mobileDrawerOpen = false"><span>⇩</span> {{ bt('navData') }} <i>↗</i></router-link>
        <router-link to="/admin" class="bhq-btn" @click="mobileDrawerOpen = false">{{ bt('switchToAdmin') }}</router-link>
      </template>
      <button type="button" class="bhq-btn" @click="mobileDrawerOpen = false; inbox.togglePanel()">{{ bt('notifications') }}</button>
      <button v-if="!bookingStore.isImpersonating" type="button" class="bhq-btn" @click="mobileDrawerOpen = false; openPasswordModal()">
        {{ bt('changePassword') }}
      </button>
      <button type="button" class="bhq-btn bhq-btn-danger" @click="handleLogout">{{ bt('logout') }}</button>
    </div>

    <!-- Change Password Modal -->
    <div v-if="passwordModalOpen" class="bhq-modal-scrim" @click.self="passwordModalOpen = false">
      <div class="bhq-modal" role="dialog" aria-modal="true">
        <div class="bhq-modal-head">
          <h2>{{ bt('changePassword') }}</h2>
          <button type="button" class="bhq-close-btn" :aria-label="bt('close')" @click="passwordModalOpen = false">×</button>
        </div>
        <form @submit.prevent="submitPasswordChange">
          <div class="bhq-modal-body">
            <div class="bhq-field-grid">
              <div class="bhq-field span-2">
                <label for="bhq-cur-pw">{{ bt('currentPassword') }}</label>
                <input id="bhq-cur-pw" v-model="pwForm.currentPassword" type="password" class="bhq-input" required />
              </div>
              <div class="bhq-field span-2">
                <label for="bhq-new-pw">{{ bt('newPassword') }}</label>
                <input id="bhq-new-pw" v-model="pwForm.newPassword" type="password" class="bhq-input" minlength="8" required />
              </div>
              <div class="bhq-field span-2">
                <label for="bhq-cfm-pw">{{ bt('confirmPassword') }}</label>
                <input id="bhq-cfm-pw" v-model="pwForm.confirmPassword" type="password" class="bhq-input" minlength="8" required />
              </div>
            </div>
            <p v-if="pwError" style="color: #943c32; margin-top: 10px; font-size: 13px;">{{ pwError }}</p>
          </div>
          <div class="bhq-modal-foot">
            <button type="button" class="bhq-btn" @click="passwordModalOpen = false">{{ bt('cancel') }}</button>
            <button type="submit" class="bhq-btn bhq-btn-primary" :disabled="pwSubmitting">{{ bt('save') }}</button>
          </div>
        </form>
      </div>
    </div>

    <!-- Toast -->
    <div v-if="bookingStore.toastMessage" class="bhq-toast" role="status">
      {{ bookingStore.toastMessage }}
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch, provide } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ScheduleNotifications from './components/ScheduleNotifications.vue'
import '@fontsource-variable/jost'
import './booking.css'
import { bookingLang, setBookingLang, bt } from './i18n'
import { useBookingStore } from './useBookingStore'
import { useAppStore } from '../stores/useAppStore'
import { changePassword, logout } from '../services/authService'
import apiClient from '../api/axios'

const route = useRoute()
const router = useRouter()
const bookingStore = useBookingStore()
const appStore = useAppStore()

const inbox = ref(null)
provide('refreshBookingInbox', () => inbox.value?.refresh())
const mobileDrawerOpen = ref(false)
const quickMenuOpen = ref(false)
const passwordModalOpen = ref(false)

function closeQuickMenu(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) quickMenuOpen.value = false
}

function quickNavigate(path, query) {
  quickMenuOpen.value = false
  router.push({ path, query: { ...query, _t: String(Date.now()) } })
}
const pwSubmitting = ref(false)
const pwError = ref('')
const pwForm = ref({ currentPassword: '', newPassword: '', confirmPassword: '' })
const teamUsers = ref([])

const impersonateCandidates = computed(() =>
  teamUsers.value.filter((u) => u.active && u.username !== bookingStore.currentUser.username)
)

const currentSectionLabel = computed(() => {
  const map = {
    BookingOverview: bt('navOverview'),
    BookingCalendar: bt('navCalendar'),
    BookingConcerts: bt('navConcerts'),
    BookingWindows: bt('navWindows'),
    BookingWishes: bt('navWishes'),
    BookingVenues: bt('navVenues'),
    BookingContacts: bt('navContacts'),
    BookingData: bt('navData')
  }
  return map[route.name] || 'Booking HQ'
})

async function loadImpersonateCandidates() {
  if (!bookingStore.isSuperAdmin || bookingStore.isImpersonating) {
    teamUsers.value = []
    return
  }
  try {
    const res = await apiClient.get('/auth/users', { handleErrorLocally: true })
    teamUsers.value = res.data?.data || []
  } catch {
    teamUsers.value = []
  }
}

async function handleImpersonateSelect(event) {
  const username = event.target.value
  if (!username) return
  event.target.value = ''
  try {
    const res = await apiClient.post('/auth/impersonate', { username }, { handleErrorLocally: true })
    if (res.data?.data) {
      appStore.setUser(res.data.data)
      localStorage.setItem('user', JSON.stringify(res.data.data))
      bookingStore.showToast(`${bt('impersonateBanner')}: ${username}`)
      router.push('/team/booking/overview')
    }
  } catch (err) {
    bookingStore.showToast(err.response?.data?.error?.message || 'Impersonation failed')
  }
}

async function exitImpersonation() {
  try {
    const res = await apiClient.post('/auth/impersonate/exit', {}, { handleErrorLocally: true })
    if (res.data?.data) {
      appStore.setUser(res.data.data)
      localStorage.setItem('user', JSON.stringify(res.data.data))
      bookingStore.showToast(bt('impersonateExit'))
      await loadImpersonateCandidates()
      router.push('/team/booking/overview')
    }
  } catch (err) {
    bookingStore.showToast(err.response?.data?.error?.message || 'Failed to exit impersonation')
  }
}

function openPasswordModal() {
  pwForm.value = { currentPassword: '', newPassword: '', confirmPassword: '' }
  pwError.value = ''
  passwordModalOpen.value = true
}

async function submitPasswordChange() {
  pwError.value = ''
  if (pwForm.value.newPassword !== pwForm.value.confirmPassword) {
    pwError.value = bt('passwordMismatch')
    return
  }
  pwSubmitting.value = true
  try {
    await changePassword(pwForm.value.currentPassword, pwForm.value.newPassword)
    passwordModalOpen.value = false
    bookingStore.showToast(bt('passwordChanged'))
    appStore.logout()
    localStorage.removeItem('user')
    router.push('/login')
  } catch (err) {
    pwError.value = err.response?.data?.error?.message || err.message || 'Failed'
  } finally {
    pwSubmitting.value = false
  }
}

function handleLogout() {
  logout()
  router.push('/login')
}

watch(() => route.fullPath, () => {
  quickMenuOpen.value = false
  mobileDrawerOpen.value = false
})

watch(() => bookingStore.role, () => {
  loadImpersonateCandidates()
})

onMounted(() => {
  loadImpersonateCandidates()
})
</script>
