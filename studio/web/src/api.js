async function request(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const studioApi = {
  me: () => request('/api/studio/auth/me'),
  login: (username, password) =>
    request('/api/studio/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  logout: () => request('/api/studio/auth/logout', { method: 'POST' }),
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
