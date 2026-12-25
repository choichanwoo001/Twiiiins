<template>
  <div class="login-shell">
    <div class="login-card">
      <div class="wordmark">TWIIIINS STUDIO</div>
      <p class="subtitle">대화로 웹사이트를 수정하고 프리뷰에서 바로 승인하세요.</p>

      <form @submit.prevent="submit" class="form">
        <label class="field">
          <span>아이디</span>
          <input v-model="username" type="text" autocomplete="username" placeholder="아이디" required />
        </label>
        <label class="field">
          <span>비밀번호</span>
          <input v-model="password" type="password" autocomplete="current-password" placeholder="••••••••" required />
        </label>
        <div v-if="error" class="error">{{ error }}</div>
        <button type="submit" class="btn-primary" :disabled="loading">
          {{ loading ? '로그인 중...' : '스튜디오 들어가기' }}
        </button>
      </form>

      <div v-if="demo" class="dev-hint">
        로컬 기본 계정 · 편집자 <code>editor / editor-dev-password</code> · 개발자 <code>dev / dev-password</code>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { studioApi } from '../api.js';

const emit = defineEmits(['logged-in']);
const demo = import.meta.env.MODE !== 'admin';
const username = ref(demo ? 'editor' : '');
const password = ref(demo ? 'editor-dev-password' : '');
const error = ref('');
const loading = ref(false);

async function submit() {
  error.value = '';
  loading.value = true;
  try {
    const { user } = await studioApi.login(username.value.trim(), password.value);
    emit('logged-in', user);
  } catch (err) {
    error.value = err.message;
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.login-shell {
  min-height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--obs-stage);
}
.login-card {
  width: 100%;
  max-width: 380px;
  background: var(--obs-surface);
  border: 1px solid var(--obs-border);
  border-radius: var(--radius-lg);
  padding: 32px 28px;
}
.wordmark {
  font-family: 'Jost', sans-serif;
  font-size: 16px;
  font-weight: 400;
  letter-spacing: 0.22em;
  color: var(--obs-text);
}
.subtitle {
  margin: 8px 0 24px;
  color: var(--obs-muted);
  font-size: 12.5px;
}
.form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--obs-muted);
}
.field input {
  background: var(--obs-bg);
  border: 1px solid var(--obs-border);
  border-radius: var(--radius-sm);
  padding: 10px 12px;
  color: var(--obs-text);
  outline: none;
  transition: border-color 0.15s;
}
.field input:focus {
  border-color: var(--obs-bronze);
}
.error {
  font-size: 12px;
  color: var(--obs-danger);
}
.btn-primary {
  margin-top: 6px;
  padding: 10px 14px;
  border: none;
  border-radius: var(--radius-sm);
  background: var(--obs-bronze);
  color: #111113;
  font-weight: 600;
  transition: background 0.15s;
}
.btn-primary:hover:not(:disabled) {
  background: var(--obs-bronze-hover);
}
.btn-primary:disabled {
  opacity: 0.6;
  cursor: default;
}
.dev-hint {
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--obs-border);
  font-size: 11px;
  color: var(--obs-subtle);
  line-height: 1.6;
}
.dev-hint code {
  color: var(--obs-muted);
}
</style>
