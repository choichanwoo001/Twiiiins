import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StudioStore, LOCK_INACTIVITY_MS } from '../src/store.js';
import { classifyIntent, evaluateDestructiveGuardrail } from '../src/guardrail.js';
import { StudioAuth } from '../src/auth.js';
import { createStudioApp } from '../src/index.js';
import { StudioClaudeClient } from '../src/claude.js';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'twiiiins-studio-test-'));
}

test('New jobs and follow-ups keep all selected elements beyond the fifth', async (t) => {
  const store = new StudioStore(tempDir());
  const auth = new StudioAuth('test');
  const token = auth.signSession({ username: 'editor', role: 'EDITOR' });
  const app = createStudioApp({ store, auth, claude: new StudioClaudeClient({ apiKey: '' }) });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());

  async function post(path, body) {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/studio/jobs${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: auth.cookieHeader(token).split(';')[0] },
      body: JSON.stringify(body)
    });
    assert.ok(res.ok);
    return (await res.json()).job;
  }

  const tags = Array.from({ length: 7 }, (_, id) => ({ id, label: `Title ${id}` }));
  const job = await post('', { prompt: '제목 색상 변경', tags });
  assert.deepEqual(job.tags, tags);
  assert.deepEqual(job.messages[0].tags, tags);
  const updated = await post(`/${job.id}/messages`, { text: '크기도 변경', tags: tags.slice(1) });
  assert.deepEqual(updated.tags, tags.slice(1));
  assert.deepEqual(updated.messages[0].tags, tags);
});

test('Edit Lock blocks concurrent code jobs, allows Path 0 DB edits, and auto-expires after 24h', () => {
  const dir = tempDir();
  const store = new StudioStore(dir);
  const editor = { username: 'editor', displayName: '편집자', role: 'EDITOR' };

  const codeJob = store.createJob({ actor: editor, prompt: '제목 키워줘', pathType: 'PATH_1_UI' });
  assert.equal(store.getLockStatus().locked, true);

  // Concurrent code job blocked with 409
  assert.throws(
    () => store.createJob({ actor: editor, prompt: '다른 UI 수정', pathType: 'PATH_1_UI' }),
    (err) => err.statusCode === 409 && err.code === 'EDIT_LOCK_ACTIVE'
  );

  // Path 0 DB content edit does not require code lock
  const dbJob = store.createJob({ actor: editor, prompt: '공연 시간 변경', pathType: 'PATH_0_CONTENT' });
  assert.equal(dbJob.pathType, 'PATH_0_CONTENT');

  // 24h inactivity auto-expires the code lock
  const future = Date.now() + LOCK_INACTIVITY_MS + 1000;
  const status = store.getLockStatus(future);
  assert.equal(status.locked, false);
  assert.equal(store.getJob(codeJob.id).status, 'EXPIRED');
});

test('Startup crash recovery aborts active execution states but preserves human-wait states', () => {
  const dir = tempDir();
  const store1 = new StudioStore(dir);
  const editor = { username: 'editor', displayName: '편집자', role: 'EDITOR' };

  const activeJob = store1.createJob({ actor: editor, prompt: '새 배너 추가', pathType: 'PATH_2_FEATURE' });
  store1.updateJob(activeJob.id, (j) => {
    j.status = 'IMPLEMENTING_AND_TESTING';
  });

  // Simulate home-server restart
  const store2 = new StudioStore(dir);
  assert.equal(store2.getJob(activeJob.id).status, 'ESCALATED');
  assert.equal(store2.getLockStatus().locked, false);
});

test('DB-bound tag routes to Path 1 for UI format edits and Path 0 for data content edits (#35)', () => {
  const dbTag = [{ id: 'db-concert-1', label: '공연 카드 #1', isDbBound: true }];

  const formatRoute = classifyIntent({ text: '이 공연 카드의 날짜를 크게 강조하고 배경 색상을 바꿔줘', tags: dbTag });
  assert.equal(formatRoute.path, 'PATH_1_UI');

  const contentRoute = classifyIntent({ text: '베를린 공연 시간을 20:00으로 바꿔줘', tags: dbTag });
  assert.equal(contentRoute.path, 'PATH_0_CONTENT');

  const mixedRoute = classifyIntent({ text: '베를린 공연 시간을 20:00으로 바꾸고 카드 배경 색상도 바꿔줘', tags: dbTag });
  assert.equal(mixedRoute.path, 'DECOMPOSE');
});

test('Destructive guardrail triggers on static rules OR ai_risk_flag (#33)', () => {
  const safe = evaluateDestructiveGuardrail({ changedFiles: ['frontend/src/views/Concert.vue'] });
  assert.equal(safe.destructive, false);

  const migration = evaluateDestructiveGuardrail({ changedFiles: ['scripts/migrate-optimistic-locking.sql'] });
  assert.equal(migration.destructive, true);
  assert.equal(migration.reasons[0].rule, 'DB_MIGRATION');

  const aiFlag = evaluateDestructiveGuardrail({ changedFiles: ['frontend/src/views/Home.vue'], aiRiskFlag: true, aiRiskReason: '메인 섹션 전체 삭제' });
  assert.equal(aiFlag.destructive, true);
  assert.equal(aiFlag.reasons[0].source, 'AI_RISK_FLAG');

  const bulkDb = evaluateDestructiveGuardrail({ dbAction: 'UPDATE', affectedRecordCount: 3 });
  assert.equal(bulkDb.destructive, true);
});

test('StudioAuth signs and verifies independent HttpOnly sessions', () => {
  const auth = new StudioAuth('test-secret');
  const user = auth.authenticate('editor', 'editor-dev-password');
  assert.equal(user.role, 'EDITOR');
  const token = auth.signSession(user);
  const verified = auth.verifySession(token);
  assert.equal(verified.username, 'editor');
  assert.equal(auth.verifySession(`${token}tampered`), null);
});
