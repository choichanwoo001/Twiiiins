import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import './style.css'

const app = createApp(App)

app.use(createPinia())
if (import.meta.env.VITE_STUDIO_BRIDGE === 'true') {
  router.afterEach((_to, _from, failure) => {
    if (!failure) window.dispatchEvent(new Event('studio:route-change'))
  })
}
app.use(router)
app.mount('#app')

