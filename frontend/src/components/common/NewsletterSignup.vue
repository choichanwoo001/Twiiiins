<template>
  <section class="newsletter-signup" aria-labelledby="newsletter-heading">
    <h2 id="newsletter-heading">{{ copy.heading }}</h2>
    <p class="signup-description">{{ copy.intro }}</p>
    <p v-if="preview" class="website-form-message">{{ copy.preview }}</p>
    <form @submit.prevent="submit" :aria-busy="busy || state === 'loading'">
      <div class="signup-fields">
        <label>{{ copy.email }}<input v-model.trim="email" type="email" autocomplete="email" maxlength="254" required :disabled="busy"></label>
        <label>{{ copy.language }}<select v-model="language" :disabled="busy"><option value="en">English</option><option value="de">Deutsch</option></select></label>
      </div>
      <label class="consent"><input v-model="consent" type="checkbox" required :disabled="busy"><span>{{ copy.consent }} <router-link to="/privacy#newsletter">{{ copy.privacy }}</router-link>.</span></label>
      <div v-if="siteKey" ref="challengeContainer"></div>
      <div v-if="challengeFailed">
        <p class="website-form-message website-form-message--error" role="alert">{{ verificationCopy.failed }}</p>
        <button class="website-button" type="button" @click="renderChallenge">{{ copy.retry }}</button>
      </div>
      <button class="website-button" :disabled="busy || !canSubmit">{{ busy ? copy.sending : copy.subscribe }}</button>
    </form>
    <div v-if="state === 'error'">
      <p class="website-form-message website-form-message--error" role="alert">{{ copy.connectionError }}</p>
      <button class="website-button" type="button" @click="checkAvailability">{{ copy.retry }}</button>
    </div>
    <p class="website-form-message"
      :class="{
        'website-form-message--success': messageKey === 'success' || messageKey === 'previewSuccess',
        'website-form-message--error': messageKey === 'error' || messageKey === 'verificationRejected'
      }"
      role="status" aria-live="polite">{{ statusMessage }}</p>
  </section>
</template>

<script>
let turnstileScript
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (!turnstileScript) {
    turnstileScript = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      const fail = () => {
        clearTimeout(timeout)
        script.remove()
        reject(new Error('Could not load Turnstile'))
      }
      const timeout = setTimeout(fail, 12000)
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.async = true
      script.onload = () => {
        clearTimeout(timeout)
        if (window.turnstile) resolve(window.turnstile)
        else fail()
      }
      script.onerror = fail
      document.head.append(script)
    }).catch(error => {
      turnstileScript = undefined
      throw error
    })
  }
  return turnstileScript
}
</script>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { websiteLanguage, useWebsiteCopy } from '../../composables/useWebsitePreferences'
import { newsletterService as service } from '../../services/newsletterService'
const preview = import.meta.env.DEV && import.meta.env.VITE_DUMMY_DATA === 'true'
const email = ref(''), language = ref(websiteLanguage.value), consent = ref(false), busy = ref(false)
const state = ref(preview ? 'preview' : 'loading'), messageKey = ref('')
const siteKey = ref(''), challengeContainer = ref(null), challengeToken = ref(''), challengeFailed = ref(false)
let widget, rendering = false
const canSubmit = computed(() => (state.value === 'ready' || state.value === 'preview')
  && (!siteKey.value || Boolean(challengeToken.value)))
const verificationCopy = useWebsiteCopy(
  { failed: 'Verification could not be completed. Please try again.', rejected: 'Verification failed. Please complete the new check and submit again.' },
  { failed: 'Die Sicherheitsprüfung konnte nicht abgeschlossen werden. Bitte versuchen Sie es erneut.', rejected: 'Die Sicherheitsprüfung ist fehlgeschlagen. Bitte schließen Sie die neue Prüfung ab und senden Sie das Formular erneut.' }
)
const copy = useWebsiteCopy({ heading: 'STAY CONNECTED', preview: 'Preview only. No subscription is saved and no email is sent.', previewSuccess: 'Preview complete. No subscription was saved and no email was sent.', loading: 'Checking subscription availability…', connectionError: 'We could not check subscription availability. Please try again.', retry: 'Try again', intro: 'Subscribe to our newsletter for the latest news, upcoming concerts, new releases, and updates from TWIIIINS.', email: 'Email address', language: 'Newsletter language', consent: 'I would like to receive the TWIIIINS newsletter. I can unsubscribe at any time. See our', privacy: 'privacy notice', subscribe: 'Subscribe', sending: 'Sending…', unavailable: 'Newsletter subscriptions are currently unavailable.', success: 'Thank you for subscribing! We’ll send you news from TWIIIINS. No further confirmation is needed.', error: 'We could not process your request. Please try again later.' },
{ heading: 'IN VERBINDUNG BLEIBEN', preview: 'Nur Vorschau. Es wird kein Abonnement gespeichert und keine E-Mail versendet.', previewSuccess: 'Vorschau abgeschlossen. Es wurde kein Abonnement gespeichert und keine E-Mail versendet.', loading: 'Die Verfügbarkeit wird geprüft…', connectionError: 'Die Verfügbarkeit konnte nicht geprüft werden. Bitte versuchen Sie es erneut.', retry: 'Erneut versuchen', intro: 'Abonnieren Sie unseren Newsletter für aktuelle Neuigkeiten, kommende Konzerte, neue Veröffentlichungen und Updates von TWIIIINS.', email: 'E-Mail-Adresse', language: 'Newsletter-Sprache', consent: 'Ich möchte den TWIIIINS-Newsletter erhalten und kann mich jederzeit abmelden. Weitere Informationen in unserer', privacy: 'Datenschutzerklärung', subscribe: 'Abonnieren', sending: 'Wird gesendet…', unavailable: 'Newsletter-Abonnements sind derzeit nicht verfügbar.', success: 'Vielen Dank für Ihr Abonnement! Sie erhalten ab jetzt Neuigkeiten von TWIIIINS. Eine weitere Bestätigung ist nicht erforderlich.', error: 'Die Anfrage konnte nicht bearbeitet werden. Bitte versuchen Sie es später erneut.' })
const statusMessage = computed(() => {
  if (state.value === 'loading') return copy.value.loading
  const message = messageKey.value === 'verificationRejected' ? verificationCopy.value.rejected : copy.value[messageKey.value]
  if (state.value === 'disabled') return [copy.value.unavailable, message].filter(Boolean).join(' ')
  return message ?? ''
})
watch(websiteLanguage, value => { language.value = value })
async function renderChallenge() {
  if (rendering) return
  rendering = true
  challengeToken.value = ''
  challengeFailed.value = false
  try {
    await nextTick()
    const turnstile = await loadTurnstile()
    if (!challengeContainer.value) return
    if (widget !== undefined) {
      turnstile.remove(widget)
      widget = undefined
    }
    widget = turnstile.render(challengeContainer.value, {
      sitekey: siteKey.value,
      action: 'newsletter_signup',
      appearance: 'interaction-only',
      size: 'flexible',
      callback: token => { challengeToken.value = token; challengeFailed.value = false },
      'expired-callback': () => { challengeToken.value = '' },
      'timeout-callback': () => { challengeToken.value = ''; challengeFailed.value = true },
      'error-callback': () => { challengeToken.value = ''; challengeFailed.value = true }
    })
  } catch {
    if (challengeContainer.value) challengeFailed.value = true
  } finally {
    rendering = false
  }
}
onBeforeUnmount(() => {
  if (widget !== undefined) window.turnstile.remove(widget)
  widget = undefined
})
async function checkAvailability() {
  if (preview) return
  messageKey.value = ''
  state.value = 'loading'
  try {
    const result = await service.available()
    if (typeof result?.available !== 'boolean') throw new Error('Invalid newsletter status')
    siteKey.value = result.available ? result.turnstileSiteKey || '' : ''
    state.value = result.available ? 'ready' : 'disabled'
    if (siteKey.value) renderChallenge()
  } catch { state.value = 'error' }
}
onMounted(checkAvailability)
async function submit() {
  if (busy.value || !consent.value || !canSubmit.value) return
  busy.value = true; messageKey.value = ''
  try {
    if (preview) messageKey.value = 'previewSuccess'
    else {
      const signup = { email: email.value, language: language.value, consent: consent.value }
      if (siteKey.value) signup.turnstileToken = challengeToken.value
      await service.subscribe(signup)
      messageKey.value = 'success'
    }
    email.value = ''; consent.value = false
  } catch (error) {
    messageKey.value = siteKey.value && error.response?.status === 403 ? 'verificationRejected' : 'error'
    if (error.response?.status === 503) state.value = 'disabled'
  }
  finally {
    if (widget !== undefined && state.value === 'ready') {
      challengeToken.value = ''
      window.turnstile.reset(widget)
    }
    busy.value = false
  }
}

</script>

<style scoped>
.newsletter-signup { flex-shrink: 0; padding-bottom: 1.8rem; border-bottom: 1px solid #e8e3dd; }
h2 { line-height: 1.4; overflow-wrap: anywhere; margin: 0 0 .75rem; font-size: 1.3rem; font-weight: 500; }
.signup-description { color: var(--color-text-tertiary); }
.website-form-message[role=alert] + .website-button { margin-block-start: .5rem; }
.signup-fields { display: flex; gap: 1rem; flex-wrap: wrap; padding-block-start: 1.5rem; }
.signup-fields label { flex: 1; min-width: 10rem; }
label { font-size: .85rem; display: block; }
input[type=email], select { display: block; box-sizing: border-box; width: 100%; margin-top: .5rem; padding: .8rem; border: 1px solid #c4b8af; background: #fff; border-radius: 0; font: inherit; color: #222; }
.consent { display: flex; align-items: flex-start; gap: .65rem; margin: 1.2rem 0; line-height: 1.6; }
.consent input { margin-top: .3rem; flex-shrink: 0; }
a { color: #815d47; } :focus-visible { outline: 2px solid #815d47; outline-offset: 3px; }
button:disabled { opacity: .6; }
</style>
