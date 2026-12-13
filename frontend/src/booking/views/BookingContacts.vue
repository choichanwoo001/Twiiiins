<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <div class="bhq-eyebrow">{{ bt('pageEyebrow') }}</div>
        <h1>{{ bt('contactsTitle') }}</h1>
        <p>{{ bt('contactsSubtitle') }}</p>
      </div>
      <div class="bhq-head-actions">
        <button type="button" class="bhq-btn bhq-btn-primary" @click="editor.open()" data-testid="add-contact-btn">
          ＋ {{ bt('addContact') }}
        </button>
      </div>
    </div>

    <div class="bhq-filterbar">
      <div class="bhq-searchbox"><input v-model="search" type="search" class="bhq-input" :placeholder="bt('searchContacts')" /></div>
    </div>

    <div v-if="filtered.length === 0" class="bhq-panel" style="text-align: center; color: var(--bhq-muted);">
      {{ bt('noResults') }}
    </div>
    <div v-else class="bhq-cards-grid" data-testid="contacts-grid">
      <article v-for="c in filtered" :key="c.id" class="bhq-contact-card">
        <div class="bhq-contact-org">
          {{ c.organization }}<span v-if="c.city"> · {{ c.city }}</span>
        </div>
        <div>
          <h3>{{ c.person || c.organization }}</h3>
          <p v-if="c.role" class="bhq-contact-role">{{ c.role }}</p>
        </div>
        <div class="bhq-contact-info">
          <div v-if="c.email">
            ✉ <a v-if="mailLink(c.email)" :href="mailLink(c.email)" :title="bt('writeEmail')">{{ c.email }}</a>
            <span v-else>{{ c.email }}</span>
          </div>
          <div v-if="c.phone">
            ☎ <a v-if="phoneLink(c.phone)" :href="phoneLink(c.phone)" :title="bt('callPhone')">{{ c.phone }}</a>
            <span v-else>{{ c.phone }}</span>
          </div>
          <div v-if="c.notes" style="color: var(--bhq-muted); font-size: 12px;">{{ c.notes }}</div>
        </div>
        <div class="bhq-contact-footer">
          <span style="font-size: 11px; color: var(--bhq-muted);">{{ c.reference || bt('contactsDirectory') }}</span>
          <button type="button" class="bhq-btn bhq-btn-sm" @click="editor.open(c)">{{ bt('edit') }}</button>
        </div>
      </article>
    </div>

    <PrivateRecordEditor ref="editor" resource="contacts" :create-title="bt('addContact')"
      :defaults="newContact" :reload="reload" v-slot="{ form }">
      <div class="bhq-field span-2">
        <label>{{ bt('organization') }}</label>
        <input v-model="form.organization" type="text" class="bhq-input" required />
      </div>
      <div class="bhq-field">
        <label>{{ bt('person') }}</label>
        <input v-model="form.person" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field">
        <label>{{ bt('role') }}</label>
        <input v-model="form.role" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field">
        <label>{{ bt('concertCity') }}</label>
        <input v-model="form.city" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field">
        <label>{{ bt('email') }}</label>
        <input v-model="form.email" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field">
        <label>{{ bt('phone') }}</label>
        <input v-model="form.phone" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field">
        <label>{{ bt('reference') }}</label>
        <input v-model="form.reference" type="text" class="bhq-input" />
      </div>
      <div class="bhq-field span-2">
        <label>{{ bt('concertNotes') }}</label>
        <textarea v-model="form.notes" rows="3" class="bhq-textarea"></textarea>
      </div>
    </PrivateRecordEditor>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePrivateLists } from '../usePrivateLists'
import { bt } from '../i18n'
import PrivateRecordEditor from '../components/PrivateRecordEditor.vue'
import { mailLink, phoneLink } from '../insightsUtils'

const route = useRoute()
const router = useRouter()
const editor = ref(null)
const newContact = { organization: '', city: '', person: '', role: '', email: '', phone: '', notes: '', reference: '' }
const { contacts, reload } = usePrivateLists('contacts')
const search = ref('')

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return contacts.value
  return contacts.value.filter((c) =>
    [c.organization, c.person, c.role, c.city, c.email, c.phone, c.notes, c.reference].some((x) => String(x || '').toLowerCase().includes(q))
  )
})

function checkQueryOpen() {
  if (route.query.new === '1') {
    editor.value.open()
    router.replace({ path: route.path })
  }
}

watch(() => route.query, checkQueryOpen)
onMounted(() => {
  reload()
  checkQueryOpen()
})
</script>
