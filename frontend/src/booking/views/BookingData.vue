<template>
  <div>
    <div class="bhq-page-head">
      <div>
        <p class="bhq-eyebrow">TWIIIINS BOOKING HQ</p>
        <h1>{{ bt('dataTitle') }}</h1>
        <p>{{ bt('dataSubtitle') }}</p>
      </div>
    </div>

    <div class="bhq-tabs">
      <button type="button" class="bhq-tab" :class="{ active: activeTab === 'backup' }" @click="activeTab = 'backup'">
        {{ bt('tabBackup') }}
      </button>
      <button type="button" class="bhq-tab" :class="{ active: activeTab === 'audit' }" @click="activeTab = 'audit'; loadAuditLogs()">
        {{ bt('tabAudit') }}
      </button>
      <button
        v-if="bookingStore.isSuperAdmin && !bookingStore.isImpersonating"
        type="button"
        class="bhq-tab"
        :class="{ active: activeTab === 'accounts' }"
        @click="activeTab = 'accounts'; loadUsers()"
        data-testid="tab-accounts"
      >
        {{ bt('tabAccounts') }}
      </button>
    </div>

    <!-- Tab 1: Backup & Restore -->
    <div v-if="activeTab === 'backup'">
      <div class="bhq-panel">
        <h2 style="margin: 0 0 8px; font-size: 17px;">{{ bt('exportJson') }}</h2>
        <p style="margin: 0 0 14px; color: var(--bhq-muted); font-size: 13px;">{{ bt('exportDesc') }}</p>
        <button type="button" class="bhq-btn bhq-btn-primary" @click="downloadExport" data-testid="export-json-btn">
          {{ bt('exportJson') }}
        </button>
      </div>

      <div v-if="bookingStore.isSuperAdmin && !bookingStore.isImpersonating" class="bhq-panel" data-testid="restore-panel">
        <h2 style="margin: 0 0 8px; font-size: 17px;">{{ bt('restoreJson') }}</h2>
        <p style="margin: 0 0 14px; color: var(--bhq-muted); font-size: 13px;">{{ bt('restoreDesc') }}</p>

        <input type="file" accept="application/json,.json" @change="handleFileSelect" data-testid="restore-file-input" />
        <p v-if="restoreError" style="color: #943c32; font-size: 13px; margin-top: 10px;">{{ restoreError }}</p>

        <div v-if="previewCounts" style="margin-top: 16px; border: 1px solid var(--bhq-line); padding: 14px; border-radius: 4px;" data-testid="restore-preview-box">
          <strong style="display: block; margin-bottom: 8px;">{{ bt('restorePreview') }}</strong>
          <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px;">
            <span v-for="(cnt, key) in previewCounts" :key="key" class="bhq-pill">{{ key }}: {{ cnt }}</span>
          </div>
          <button type="button" class="bhq-btn bhq-btn-danger" :disabled="restoring" @click="confirmRestore" data-testid="restore-confirm-btn">
            {{ bt('restoreConfirm') }}
          </button>
        </div>
      </div>
    </div>

    <!-- Tab 2: Audit Logs -->
    <div v-else-if="activeTab === 'audit'">
      <div class="bhq-table-wrap">
        <table class="bhq-table" data-testid="audit-logs-table">
          <thead>
            <tr>
              <th>{{ bt('auditOccurredAt') }}</th>
              <th>{{ bt('auditActor') }}</th>
              <th>{{ bt('auditEffective') }}</th>
              <th>{{ bt('auditAction') }}</th>
              <th>{{ bt('auditEntity') }}</th>
              <th>{{ bt('auditSummary') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="auditLogs.length === 0">
              <td colspan="6" style="text-align: center; color: var(--bhq-muted);">{{ bt('noResults') }}</td>
            </tr>
            <tr v-for="log in auditLogs" :key="log.id">
              <td :data-label="bt('auditOccurredAt')">{{ formatInstant(log.occurredAt) }}</td>
              <td :data-label="bt('auditActor')"><strong>{{ log.actorUsername }}</strong></td>
              <td :data-label="bt('auditEffective')">{{ log.effectiveUsername }}</td>
              <td :data-label="bt('auditAction')"><span class="bhq-pill">{{ log.action }}</span></td>
              <td :data-label="bt('auditEntity')">{{ log.entityType }} {{ log.entityId ? '#' + log.entityId : '' }}</td>
              <td :data-label="bt('auditSummary')" style="max-width: 280px; overflow-wrap: anywhere; font-size: 12px;">
                {{ summarizeJson(log.afterJson || log.beforeJson) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Tab 3: Team Accounts (SUPER_ADMIN only) -->
    <div v-else-if="activeTab === 'accounts' && bookingStore.isSuperAdmin && !bookingStore.isImpersonating">
      <div class="bhq-panel">
        <h2 style="margin: 0 0 12px; font-size: 16px;">{{ bt('addAccount') }}</h2>
        <form @submit.prevent="createAccount" class="bhq-filterbar" style="margin-bottom: 0;">
          <input v-model="newUser.username" type="text" class="bhq-input" :placeholder="bt('username')" required />
          <input v-model="newUser.password" type="password" class="bhq-input" :placeholder="bt('password')" minlength="8" required />
          <select v-model="newUser.role" class="bhq-select">
            <option value="BOOKING">BOOKING</option>
            <option value="ADMIN">ADMIN</option>
            <option value="SUPER_ADMIN">SUPER_ADMIN</option>
          </select>
          <button type="submit" class="bhq-btn bhq-btn-primary" data-testid="create-account-btn">{{ bt('addAccount') }}</button>
        </form>
      </div>

      <div class="bhq-table-wrap">
        <table class="bhq-table" data-testid="accounts-table">
          <thead>
            <tr>
              <th>{{ bt('username') }}</th>
              <th>{{ bt('role') }}</th>
              <th>{{ bt('dayStatus') }}</th>
              <th>{{ bt('lastLogin') }}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="u in users" :key="u.id">
              <td :data-label="bt('username')"><strong>{{ u.username }}</strong></td>
              <td :data-label="bt('role')">
                <select :value="u.role" class="bhq-select" @change="updateUserRole(u, $event.target.value)">
                  <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                  <option value="ADMIN">ADMIN</option>
                  <option value="BOOKING">BOOKING</option>
                </select>
              </td>
              <td :data-label="bt('dayStatus')">
                <span class="bhq-pill" :class="u.active ? 'open' : 'blocked'">{{ u.active ? bt('active') : bt('inactive') }}</span>
              </td>
              <td :data-label="bt('lastLogin')">{{ formatInstant(u.lastLoginAt) }}</td>
              <td style="display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap;">
                <button type="button" class="bhq-btn bhq-btn-sm" @click="toggleUserActive(u)">
                  {{ u.active ? bt('inactive') : bt('active') }}
                </button>
                <button type="button" class="bhq-btn bhq-btn-sm" @click="openResetModal(u)">
                  {{ bt('resetPassword') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Reset Password Modal -->
    <div v-if="resetTarget" class="bhq-modal-scrim" @click.self="resetTarget = null">
      <div class="bhq-modal" role="dialog" aria-modal="true">
        <div class="bhq-modal-head">
          <h2>{{ bt('resetPassword') }}: {{ resetTarget.username }}</h2>
          <button type="button" class="bhq-btn bhq-btn-sm" @click="resetTarget = null">{{ bt('close') }}</button>
        </div>
        <form @submit.prevent="submitResetPassword">
          <div class="bhq-modal-body">
            <div class="bhq-field">
              <label>{{ bt('newPassword') }}</label>
              <input v-model="resetPasswordValue" type="password" class="bhq-input" minlength="8" required />
            </div>
          </div>
          <div class="bhq-modal-foot">
            <button type="button" class="bhq-btn" @click="resetTarget = null">{{ bt('cancel') }}</button>
            <button type="submit" class="bhq-btn bhq-btn-primary">{{ bt('save') }}</button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import apiClient from '../../api/axios'
import { bt } from '../i18n'
import { useBookingStore } from '../useBookingStore'

const bookingStore = useBookingStore()
const activeTab = ref('backup')

// Restore state
const rawJsonText = ref('')
const previewCounts = ref(null)
const restoreError = ref('')
const restoring = ref(false)

// Audit logs
const auditLogs = ref([])

// Accounts
const users = ref([])
const newUser = ref({ username: '', password: '', role: 'BOOKING' })
const resetTarget = ref(null)
const resetPasswordValue = ref('')

async function downloadExport() {
  try {
    const res = await apiClient.get('/booking/export', { handleErrorLocally: true })
    const blob = new Blob([JSON.stringify(res.data?.data || {}, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `twiiiins-booking-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    bookingStore.showToast('JSON exported')
  } catch (err) {
    bookingStore.showToast(err.response?.data?.error?.message || 'Export failed')
  }
}

async function handleFileSelect(event) {
  restoreError.value = ''
  previewCounts.value = null
  rawJsonText.value = ''
  const file = event.target.files?.[0]
  if (!file) return
  if (file.size > 3 * 1024 * 1024) {
    restoreError.value = 'File exceeds 3MB limit.'
    return
  }
  try {
    const text = await file.text()
    const parsed = JSON.parse(text)
    const keys = ['days', 'history', 'wishes', 'leads', 'venues', 'contacts', 'windows']
    for (const k of keys) {
      if (!Array.isArray(parsed[k])) {
        throw new Error(`Missing array key: ${k}`)
      }
    }
    const nonEmptyDays = parsed.days.filter((d) => {
      const st = String(d.status || 'Not specified')
      const empty =
        st.toLowerCase() === 'not specified' &&
        !d.availability && !d.title && !d.city && !d.contact && !d.notes &&
        !d.festival && !d.private && !d.privateEvent && !d.wedding && !d.fixed && !d.available
      return !empty
    }).length
    rawJsonText.value = text
    previewCounts.value = {
      days: nonEmptyDays,
      history: parsed.history.length,
      wishes: parsed.wishes.length,
      leads: parsed.leads.length,
      venues: parsed.venues.length,
      contacts: parsed.contacts.length,
      windows: parsed.windows.length
    }
  } catch (err) {
    restoreError.value = err.message || 'Invalid JSON file'
  }
}

async function confirmRestore() {
  if (!rawJsonText.value) return
  restoring.value = true
  restoreError.value = ''
  try {
    const res = await apiClient.post('/booking/restore', rawJsonText.value, {
      headers: { 'Content-Type': 'application/json' },
      handleErrorLocally: true
    })
    bookingStore.showToast(bt('restoreSuccess'))
    previewCounts.value = null
    rawJsonText.value = ''
    if (res.data?.data?.snapshotFile) {
      bookingStore.showToast(`${bt('restoreSuccess')} (${res.data.data.snapshotFile})`)
    }
  } catch (err) {
    restoreError.value = err.response?.data?.error?.message || 'Restore failed'
  } finally {
    restoring.value = false
  }
}

async function loadAuditLogs() {
  try {
    const res = await apiClient.get('/booking/audit-logs', { params: { limit: 150 }, handleErrorLocally: true })
    auditLogs.value = res.data?.data || []
  } catch {
    auditLogs.value = []
  }
}

async function loadUsers() {
  try {
    const res = await apiClient.get('/auth/users', { handleErrorLocally: true })
    users.value = res.data?.data || []
  } catch {
    users.value = []
  }
}

async function createAccount() {
  try {
    await apiClient.post('/auth/users', newUser.value, { handleErrorLocally: true })
    newUser.value = { username: '', password: '', role: 'BOOKING' }
    await loadUsers()
    bookingStore.showToast('Account created')
  } catch (err) {
    bookingStore.showToast(err.response?.data?.error?.message || 'Failed to create account')
  }
}

async function updateUserRole(user, role) {
  try {
    await apiClient.put(`/auth/users/${user.id}`, { role }, { handleErrorLocally: true })
    await loadUsers()
    bookingStore.showToast('Role updated')
  } catch (err) {
    bookingStore.showToast(err.response?.data?.error?.message || 'Update failed')
    await loadUsers()
  }
}

async function toggleUserActive(user) {
  try {
    await apiClient.put(`/auth/users/${user.id}`, { active: !user.active }, { handleErrorLocally: true })
    await loadUsers()
    bookingStore.showToast('Status updated')
  } catch (err) {
    bookingStore.showToast(err.response?.data?.error?.message || 'Update failed')
  }
}

function openResetModal(user) {
  resetTarget.value = user
  resetPasswordValue.value = ''
}

async function submitResetPassword() {
  if (!resetTarget.value) return
  try {
    await apiClient.post(`/auth/users/${resetTarget.value.id}/reset-password`, { newPassword: resetPasswordValue.value }, { handleErrorLocally: true })
    bookingStore.showToast('Password reset')
    resetTarget.value = null
  } catch (err) {
    bookingStore.showToast(err.response?.data?.error?.message || 'Reset failed')
  }
}

function formatInstant(iso) {
  if (!iso) return '—'
  return String(iso).replace('T', ' ').slice(0, 19)
}

function summarizeJson(raw) {
  if (!raw) return '—'
  return raw.length > 140 ? raw.slice(0, 140) + '…' : raw
}
</script>
