import { createRouter, createWebHistory } from 'vue-router'
import { useAppStore } from '../stores'
import Home from '../views/Home.vue'
import About from '../views/About.vue'
import Projects from '../views/Projects.vue'
import ProjectDetail from '../views/ProjectDetail.vue'
import Concert from '../views/Concert.vue'
import Media from '../views/Media.vue'
import News from '../views/News.vue'
import Shop from '../views/Shop.vue'
import Contact from '../views/Contact.vue'
import Privacy from '../views/Privacy.vue'
const Admin = () => import('../views/Admin.vue')
const BookingLayout = () => import('../booking/BookingLayout.vue')
const BookingOverview = () => import('../booking/views/BookingOverview.vue')
const BookingCalendar = () => import('../booking/views/BookingCalendar.vue')
const BookingConcerts = () => import('../booking/views/BookingConcerts.vue')
const BookingWindows = () => import('../booking/views/BookingWindows.vue')
const BookingWishes = () => import('../booking/views/BookingWishes.vue')
const BookingVenues = () => import('../booking/views/BookingVenues.vue')
const BookingContacts = () => import('../booking/views/BookingContacts.vue')
const BookingData = () => import('../booking/views/BookingData.vue')
import Login from '../views/Login.vue'
import NewsletterAction from '../views/NewsletterAction.vue'
import apiClient from '../api/axios'

const routes = [
  ...(import.meta.env.DEV && import.meta.env.VITE_DUMMY_DATA === 'true'
    ? [{ path: '/dev/newsletter', name: 'NewsletterDemo', meta: { hideSiteChrome: true }, component: () => import('../views/NewsletterDemo.vue') }] : []),
  { path: '/newsletter/confirm', name: 'NewsletterConfirm', component: NewsletterAction },
  { path: '/newsletter/unsubscribe', name: 'NewsletterUnsubscribe', component: NewsletterAction },
  { path: '/privacy', name: 'Privacy', component: Privacy },
  {
    path: '/',
    name: 'Home',
    component: Home
  },
  {
    path: '/about',
    name: 'About',
    component: About
  },
  {
    path: '/projects',
    name: 'Projects',
    component: Projects
  },
  {
    path: '/projects/:slug',
    name: 'ProjectDetail',
    component: ProjectDetail
  },
  {
    path: '/concerts',
    name: 'Concert',
    component: Concert
  },
  {
    path: '/media',
    name: 'Media',
    component: Media
  },
  { path: '/news', name: 'News', component: News },
  {
    path: '/shop',
    name: 'Shop',
    component: Shop
  },
  {
    path: '/contact',
    name: 'Contact',
    component: Contact
  },
  {
    path: '/login',
    name: 'Login',
    component: Login
  },
  {
    path: '/admin',
    name: 'Admin',
    component: Admin,
    meta: { requiresAuth: true, allowedRoles: ['SUPER_ADMIN', 'ADMIN'] }
  },
  {
    path: '/team/booking',
    component: BookingLayout,
    redirect: '/team/booking/overview',
    meta: { requiresAuth: true, hideSiteChrome: true, allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'BOOKING'] },
    children: [
      { path: 'overview', name: 'BookingOverview', component: BookingOverview },
      { path: 'calendar', name: 'BookingCalendar', component: BookingCalendar },
      { path: 'concerts', name: 'BookingConcerts', component: BookingConcerts },
      { path: 'windows', name: 'BookingWindows', component: BookingWindows },
      { path: 'wishes', name: 'BookingWishes', component: BookingWishes, meta: { allowedRoles: ['SUPER_ADMIN', 'ADMIN'] } },
      { path: 'venues', name: 'BookingVenues', component: BookingVenues, meta: { allowedRoles: ['SUPER_ADMIN', 'ADMIN'] } },
      { path: 'contacts', name: 'BookingContacts', component: BookingContacts, meta: { allowedRoles: ['SUPER_ADMIN', 'ADMIN'] } },
      { path: 'data', name: 'BookingData', component: BookingData, meta: { allowedRoles: ['SUPER_ADMIN', 'ADMIN'] } }
    ]
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (to.path === from.path && to.hash === from.hash && to.query.lang !== from.query.lang) {
      const { lang: nextLanguage, ...nextQuery } = to.query
      const { lang: previousLanguage, ...previousQuery } = from.query
      if (JSON.stringify(nextQuery) === JSON.stringify(previousQuery)) return false
    }
    if (to.hash) return { el: to.hash, top: 128 }
    return savedPosition || { top: 0 }
  }
})

// 인증 및 역할 가드
router.beforeEach(async (to) => {
  if (to.name === 'Media' && to.query.section === 'news') {
    const { section, ...query } = to.query
    return { name: 'News', query, hash: to.hash }
  }
  const appStore = useAppStore()
  const requiresAuth = to.matched.some((r) => r.meta.requiresAuth)
  if (!requiresAuth && to.name !== 'Login') return true

  if (localStorage.getItem('token')) {
    try {
      const response = await apiClient.get('/auth/me', { handleErrorLocally: true })
      const userData = response.data.data
      appStore.setUser(userData)
      const role = userData?.role || 'ADMIN'

      if (to.name === 'Login') {
        return role === 'BOOKING' ? '/team/booking/overview' : { name: 'Admin' }
      }

      const restricted = [...to.matched].reverse().find((r) => Array.isArray(r.meta.allowedRoles))
      if (restricted && !restricted.meta.allowedRoles.includes(role)) {
        return role === 'BOOKING' ? '/team/booking/overview' : { name: 'Admin' }
      }

      return true
    } catch {
      appStore.logout()
      localStorage.removeItem('user')
    }
  }
  if (requiresAuth) return { name: 'Login', query: { redirect: to.fullPath } }
  return true
})

export default router
