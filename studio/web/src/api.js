async function request(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    credentials: 'same-origin',
    redirect: 'manual',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const redirected = res.type === 'opaqueredirect' || !res.headers.get('content-type')?.includes('application/json');
  const data = redirected ? {} : await res.json().catch(() => ({}));
  if (!res.ok || redirected) {
    const err = new Error(data.message || data.error || (redirected ? '로그인 상태를 다시 확인해 주세요.' : 'HTTP ' + res.status));
    err.status = redirected ? 401 : res.status;
    err.data = data;
    if ((err.status === 401 && data.error !== 'INVALID_CREDENTIALS') || ['ADMIN_ONLY', 'HOST_DENIED', 'ACCESS_UNAVAILABLE'].includes(data.error)) {
      window.dispatchEvent(new CustomEvent('studio-auth-error', { detail: err }));
    }
    throw err;
  }
  return data;
}

export const studioApi = {
  me: () => request('/api/studio/auth/me'),
  login: (username, password) =>
    request('/api/studio/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  logout: () => request('/api/studio/auth/logout', { method: 'POST' }),
  chat: (payload) => request('/api/studio/chat', { method: 'POST', body: JSON.stringify(payload) }),
  job: id => request('/api/studio/jobs/'+id),
  listJobs: () => request('/api/studio/jobs'),
  createJob: (payload) => request('/api/studio/jobs', { method: 'POST', body: JSON.stringify(payload) }),
  sendMessage: (jobId, payload) =>
    request(`/api/studio/jobs/${jobId}/messages`, { method: 'POST', body: JSON.stringify(payload) }),
  approvePreview: (jobId, payload = {}) =>
    request(`/api/studio/jobs/${jobId}/approve-preview`, { method: 'POST', body: JSON.stringify(payload) }),
  devApprove: (jobId) => request(`/api/studio/jobs/${jobId}/dev-approve`, { method: 'POST' }),
  rollback: (jobId) => request(`/api/studio/jobs/${jobId}/rollback`, { method: 'POST' }),
  escalate: (jobId, reason) =>
    request(`/api/studio/jobs/${jobId}/escalate`, { method: 'POST', body: JSON.stringify({ reason }) }),
  cancel: (jobId) => request(`/api/studio/jobs/${jobId}/cancel`, { method: 'POST' }),
  forceUnlock: (reason) =>
    request('/api/studio/lock/force-unlock', { method: 'POST', body: JSON.stringify({ reason }) }),
  auditLogs: () => request('/api/studio/audit-logs')
};
