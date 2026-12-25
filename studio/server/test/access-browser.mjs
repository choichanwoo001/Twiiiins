// Offline Cloudflare edge simulation. Build both sites before running this script.
import { chromium, expect } from '../../../frontend/node_modules/@playwright/test/index.mjs';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { createStudioApp } from '../src/index.js';
import { StudioStore } from '../src/store.js';
import { StudioWorker } from '../src/worker.js';
import { AdminAuth, createAccount } from '../src/admin.js';
import { randomUUID } from 'node:crypto';
import { fixture } from './access-fixture.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-browser-'));
const admin = process.argv.includes('--admin');
const password = randomUUID();
const { auth, issue } = admin ? {
  auth:new AdminAuth({STUDIO_HOST:'studio.twiiiins.com', STUDIO_PREVIEW_HOST:'preview-studio.twiiiins.com',
    STUDIO_TUNNEL_ENABLED:'false',STUDIO_GIT_PUSH_ENABLED:'false',STUDIO_SERVER_AI_ENABLED:'true'},
    await createAccount('tester',password)), issue:async()=>null
} : await fixture({ STUDIO_SERVER_AI_ENABLED: 'true' });
const live = process.argv.includes('--live-chat');
const server = createStudioApp({
  auth, provider: 'codex', store: new StudioStore(work),
  worker: new StudioWorker({ repoRoot: root, gitPushEnabled: false }),
  ...(live ? {} : { codex: async () => '연결 확인' })
}).listen(0, '127.0.0.1');
await once(server, 'listening');
let port = server.address().port;
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', windowsHide: true }).trim();
let container, browser;
try {
  if (process.argv.includes('--gateway')) {
    const config = path.join(root, 'studio/nginx');
    const upstream = admin ? fs.readFileSync(path.join(config,'oci.conf'),'utf8')
      .replace(/server \{[\s\S]*?listen 443 ssl http2;/,'server { listen 80;')
      .replace(/^ +ssl_certificate.*$/gm,'')
      .replace('unix:/run/studio/api.sock:', 'host.docker.internal:'+port)
      : fs.readFileSync(path.join(config, 'docker.conf'), 'utf8')
      .replace('studio-server:4170', 'host.docker.internal:' + port);
    fs.writeFileSync(path.join(work, 'gateway.conf'), upstream);
    container = docker('run', '-d', '--rm', '-p', '127.0.0.1::80',
      '-v', path.join(work, 'gateway.conf') + ':/etc/nginx/conf.d/default.conf:ro',
      '-v', path.join(config, 'studio.conf') + ':/etc/nginx/studio.conf:ro', 'nginx:1.28-alpine');
    port = Number(docker('port', container, '80/tcp').split(':').pop());
    docker('exec', container, 'nginx', '-t');
  }
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1450, height: 920 } });
  page.setDefaultTimeout(10000);
  page.on('pageerror', err => console.error('Page error:', err.message.slice(0, 100)));
  const token = await issue();
  let assertion = token;
  let loggedOut = false;
  const ui = 'https://' + auth.host;
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (![auth.host, auth.preview].includes(url.host)) return route.abort();
    if (url.pathname === '/cdn-cgi/access/logout') {
      loggedOut = true;
      assertion = '';
      return route.fulfill({ status: 200, body: 'Logged out', contentType: 'text/html' });
    }
    const headers = admin ? {
      host:url.host, 'x-forwarded-proto':'https', 'x-forwarded-host':url.host,
      cookie:await req.headerValue('cookie') || '', ...(req.headers().origin && {origin:req.headers().origin}),
      ...(req.headers()['content-type'] && {'content-type':req.headers()['content-type']})
    } : {
      host: url.host, 'sec-fetch-dest': req.isNavigationRequest() ? 'document' : 'empty',
      'cf-access-jwt-assertion': assertion, 'content-type': 'application/json',
      ...(req.headers().origin && { origin: req.headers().origin })
    };
    const response = await new Promise((resolve, reject) => {
      const request = http.request({
        host: '127.0.0.1', port, headers, method: req.method(), path: url.pathname + url.search
      }, res => {
        const chunks = [];
        res.on('data', data => chunks.push(data));
        res.on('end', () => {
          const { connection, 'transfer-encoding': encoding, ...headers } = res.headers;
          resolve({ body: Buffer.concat(chunks), status: res.statusCode, headers });
        });
      });
      request.on('error', reject);
      request.end(req.postDataBuffer());
    });
    if (response.status >= 500) console.error(url.pathname, response.status);
    await route.fulfill(response).catch(() => {}); // iframe may have been removed on logout
  });
  if (admin) {
    await page.goto(ui);
    await expect(page.locator('input[type=password]')).toHaveValue('');
    await expect(page.locator('.dev-hint')).toHaveCount(0);
    await page.locator('input[type=text]').fill('tester');
    await page.locator('input[type=password]').fill('invalid');
    await page.locator('button[type=submit]').click();
    await expect(page.locator('.error')).toBeVisible();
    await page.locator('input[type=password]').fill(password);
    await page.locator('button[type=submit]').click();
    await expect(page.locator('.bridge-pill')).toContainText('브릿지 연결됨');
    await page.reload();
  } else {
  assertion = await issue({ email: 'another@example.test' });
  const denied = await page.goto(ui);
  expect(denied.status()).toBe(403);
  await expect(page.getByText('등록된 관리자만 접속할 수 있습니다.')).toBeVisible();
  assertion = token;
  await page.goto(ui);
  await expect(page.locator('.identity')).toContainText(auth.email);
  }
  await expect(page.locator('input[type=password]')).toHaveCount(0);
  await expect(page.locator('.bridge-pill')).toContainText('브릿지 연결됨');
  const frame = page.frameLocator('iframe[title="Twiiiins 수정 화면"]');
  await page.getByRole('button', { name: '탐색 모드' }).click();
  await frame.getByRole('button', { name: 'Reject optional' }).click();
  await page.getByRole('button', { name: '요소 선택 모드' }).click();
  await frame.locator('h1[data-studio-source]').first().click();
  await expect(page.locator('.tag-chip')).toHaveCount(1);
  await page.getByRole('button', { name: '모두 지우기' }).click();
  await page.getByRole('button', { name: 'AI 채팅' }).click();
  await page.getByPlaceholder('AI에게 질문해 보세요').fill('연결 테스트입니다. "연결 확인" 두 단어만 답하세요.');
  await page.getByRole('button', { name: '전송' }).click();
  await expect(page.locator('.msg-row.ai')).toContainText('연결 확인', { timeout: live ? 125000 : 5000 });
  console.log('Admin login, isolated preview, selection and ' + (live ? 'live' : 'mock') + ' chat passed.');
  if (admin) {
    await page.getByRole('button',{name:'로그아웃'}).click();
    await expect(page.locator('input[type=password]')).toBeVisible();
    await page.reload();
    await expect(page.locator('input[type=password]')).toBeVisible();
    console.log('Single-admin login, session restore and logout passed.');
  } else {
  assertion = await issue({ exp: Math.floor(Date.now() / 1000) - 1 });
  await page.getByPlaceholder('AI에게 질문해 보세요').fill('session expired');
  await page.getByRole('button', { name: '전송' }).click();
  await expect(page.locator('.access-state')).toContainText('만료');
  await expect(page.locator('input[type=password]')).toHaveCount(0);
  assertion = token;
  await page.getByText('다시 접속').click();
  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page.locator('body')).toContainText('Logged out');
  expect(loggedOut).toBe(true);
  console.log('Expiration, sign-in and logout passed.');
  }
} finally {
  await browser?.close();
  server.close();
  if (container) docker('stop', '-t', '1', container);
  fs.rmSync(work, { recursive: true, force: true });
}
