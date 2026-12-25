import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadAuth } from '../src/access.js';
import { StudioAuth } from '../src/auth.js';
import { createStudioApp } from '../src/index.js';
import { StudioWorker } from '../src/worker.js';
import { StudioStore } from '../src/store.js';
import { env, fixture } from './access-fixture.js';

async function start(t, options) {
  const { auth, issue } = await fixture(options);
  const root = mkdtempSync(join(tmpdir(), 'studio-access-'));
  const store = new StudioStore(root);
  const calls = [];
  const server = createStudioApp({
    auth, store, provider: 'codex', worker: new StudioWorker({ repoRoot: root, gitPushEnabled: false }),
    codex: async messages => { calls.push(messages); return '인증 확인'; }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); rmSync(root, { recursive: true, force: true }); });
  const request = (token, path = '/api/studio/auth/me', body, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1', port: server.address().port, path, method: body ? 'POST' : 'GET',
      headers: {
        Host: env.STUDIO_HOST, Origin: 'https://' + env.STUDIO_HOST, 'Content-Type': 'application/json',
        ...(token && { 'Cf-Access-Jwt-Assertion': token }), ...headers
      }
    }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
  return { auth, issue, request, calls, store };
}

test('Production fails closed on partial setup, ambiguous identity or enabled push', () => {
  for (const settings of [
    {}, { STUDIO_AUTH_MODE: 'local' }, { STUDIO_AUTH_MODE: 'invalid' },
    { ...env, STUDIO_ADMIN_EMAIL: 'a@site.test,b@site.test' },
    { ...env, CF_ACCESS_TEAM: 'bad.invalid/other' }, { ...env, CF_ACCESS_AUD: '' },
    { ...env, STUDIO_PREVIEW_HOST: env.STUDIO_HOST }, { ...env, STUDIO_GIT_PUSH_ENABLED: 'true' }
  ]) assert.throws(() => loadAuth({ NODE_ENV: 'production', ...settings }));
  assert.equal(loadAuth(env).mode, 'cloudflare');
});

test('Access gates UI, API and preview and never accepts local login, cookies or email headers', async t => {
  const { issue, request, calls } = await start(t);
  const local = new StudioAuth('test');
  const cookie = local.cookieHeader(local.signSession({ username: 'dev', role: 'DEVELOPER' }));
  for (const host of [env.STUDIO_HOST, env.STUDIO_PREVIEW_HOST]) {
    for (const path of ['/', '/concerts', '/assets/app.js', '/api/studio/jobs']) {
      assert.equal((await request(null, path, null, {
        Host: host, Cookie: cookie, 'Cf-Access-Authenticated-User-Email': env.STUDIO_ADMIN_EMAIL
      })).status, 401);
    }
  }
  const jwt = await issue();
  assert.equal((await request(jwt, '/api/studio/auth/login', {})).status, 403);
  assert.equal((await request(jwt, '/api/studio/jobs', null, { Host: env.STUDIO_PREVIEW_HOST })).status, 404);
  assert.equal((await request(jwt, '/api/studio/chat', { text: 'test' })).status, 503);
  assert.equal(JSON.parse((await request(jwt, '/api/studio/jobs')).text).aiDisabled, true);
  assert.equal(calls.length, 0);
});

test('Rejects expired, altered and wrong-application JWTs and unregistered identities', async t => {
  const { request, issue, calls } = await start(t, { STUDIO_SERVER_AI_ENABLED: 'true' });
  const other = await fixture();
  const now = Math.floor(Date.now() / 1000);
  for (const jwt of [
    'invalid', await other.issue(), await issue({ exp: now - 1 }), await issue({ iat: now - 86401 }),
    await issue({ nbf: now + 300 }), await issue({ exp: undefined }), await issue({ email: undefined }),
    await issue({ iss: 'https://other.cloudflareaccess.com' }), await issue({ aud: ['other'] })
  ]) assert.equal((await request(jwt, '/api/studio/chat', { text: 'test' })).status, 401);
  for (const claims of [{ email: 'other@example.test' }, { type: 'org' }]) {
    assert.equal((await request(await issue(claims))).status, 403);
  }
  assert.equal(calls.length, 0);
});

test('Administrator gets one mapped identity, same-origin actions, expiry and Access logout', async t => {
  const { request, issue, calls } = await start(t, { STUDIO_SERVER_AI_ENABLED: 'true' });
  const jwt = await issue({ email: 'ADMIN@example.test' });
  const me = await request(jwt);
  assert.equal(me.status, 200);
  const data = JSON.parse(me.text);
  assert.equal(data.user.email, env.STUDIO_ADMIN_EMAIL);
  assert.equal(data.user.role, 'DEVELOPER');
  assert.equal(data.previewUrl, 'https://' + env.STUDIO_PREVIEW_HOST);
  assert.ok(data.expiresAt > Date.now());
  assert.equal(me.headers['set-cookie'], undefined);
  assert.equal(me.headers['cache-control'], 'private, no-store');
  assert.equal((await request(jwt, '/', null, { Host: 'untrusted.test' })).status, 403);
  for (const headers of [{ Origin: 'https://' + env.STUDIO_PREVIEW_HOST }, { Origin: 'null' },
    { Host: env.STUDIO_PREVIEW_HOST }, { 'Content-Type': 'text/plain' }]) {
    assert.equal((await request(jwt, '/api/studio/chat', { text: 'hi' }, headers)).status, 403);
  }
  assert.equal((await request(jwt, '/api/studio/chat', { text: 'hi' })).status, 200);
  assert.equal(calls.length, 1);
  const logout = await request(jwt, '/api/studio/auth/logout', {});
  assert.equal(JSON.parse(logout.text).logoutUrl, '/cdn-cgi/access/logout');
  assert.equal((await request(null)).status, 401);
});
