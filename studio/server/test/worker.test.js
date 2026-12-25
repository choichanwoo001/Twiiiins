import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validatePath1Allowlist, applyFilePatches, StudioWorker } from '../src/worker.js';
import { extractJsonObject, resolveTaggedFiles } from '../src/claude.js';

test('validatePath1Allowlist allows public frontend/src files and blocks admin/backend/traversal', () => {
  assert.equal(validatePath1Allowlist(['frontend/src/views/Concert.vue', 'frontend/src/style.css']).ok, true);

  const blocked = validatePath1Allowlist([
    'frontend/src/views/Admin.vue',
    'frontend/src/views/Login.vue',
    'frontend/src/components/admin/NewsletterAdmin.vue',
    'backend/src/main/java/com/twiiiins/entity/Concert.java',
    '../secrets.env'
  ]);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.violations.length, 5);
});

test('applyFilePatches updates files safely and blocks path traversal', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twiiiins-patch-test-'));
  const targetDir = path.join(dir, 'frontend', 'src');
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, 'sample.txt'), 'hello world', 'utf8');

  const applied = applyFilePatches(dir, [
    { path: 'frontend/src/sample.txt', mode: 'replace', find: 'world', replace: 'twiiiins' }
  ]);
  assert.deepEqual(applied, ['frontend/src/sample.txt']);
  assert.equal(fs.readFileSync(path.join(targetDir, 'sample.txt'), 'utf8'), 'hello twiiiins');

  assert.throws(() =>
    applyFilePatches(dir, [{ path: '../outside.txt', mode: 'write', content: 'bad' }])
  );
});

test('StudioWorker.runQualityGate retries up to 3 times and escalates on persistent build failure', async () => {
  let calls = 0;
  const workerRetrySuccess = new StudioWorker({
    repoRoot: os.tmpdir(),
    runCommand: async () => {
      calls += 1;
      if (calls === 1) throw new Error('syntax error');
      return { stdout: 'ok', stderr: '' };
    }
  });
  let fixCalled = 0;
  const okResult = await workerRetrySuccess.runQualityGate({
    pathType: 'PATH_1_UI',
    changedFiles: ['frontend/src/views/Concert.vue'],
    selfFix: async () => {
      fixCalled += 1;
    }
  });
  assert.equal(okResult.ok, true);
  assert.equal(okResult.attempts, 2);
  assert.equal(fixCalled, 1);

  const workerAlwaysFail = new StudioWorker({
    repoRoot: os.tmpdir(),
    runCommand: async () => {
      throw new Error('persistent build failure');
    }
  });
  const failResult = await workerAlwaysFail.runQualityGate({
    pathType: 'PATH_1_UI',
    changedFiles: ['frontend/src/views/Concert.vue']
  });
  assert.equal(failResult.ok, false);
  assert.equal(failResult.escalate, true);
  assert.equal(failResult.attempts, 3);
});

test('StudioWorker.publishApprovedJob cannot push even if the old push flag is set', async () => {
  const worker = new StudioWorker({ repoRoot: os.tmpdir(), gitPushEnabled: true, runCommand: () => assert.fail('unexpected Git mutation') });
  const res = await worker.publishApprovedJob({
    jobId: 'job-1',
    summary: '공연 제목 여백 확대',
    changedFiles: ['frontend/src/views/Concert.vue']
  });
  assert.equal(res.dryRun, true);
  assert.equal(res.pushed, false);
});

test('extractJsonObject parses fenced and raw JSON patch payloads cleanly', () => {
  const fenced = 'Here is the patch:\n```json\n{"replyText":"완료","patches":[{"path":"frontend/src/style.css"}]}\n```';
  const parsed = extractJsonObject(fenced);
  assert.equal(parsed.replyText, '완료');
  assert.equal(parsed.patches.length, 1);

  assert.equal(extractJsonObject('not json at all'), null);
});

test('resolveTaggedFiles loads safe tagged source files and ignores traversal', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twiiiins-tag-files-'));
  fs.mkdirSync(path.join(dir, 'frontend', 'src', 'views'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'frontend', 'src', 'views', 'Concert.vue'), '<template><div>ok</div></template>');

  const files = resolveTaggedFiles(dir, [
    { source: 'src/views/Concert.vue:2' },
    { source: '../../etc/passwd:1' }
  ]);
  assert.equal(files.size, 1);
  assert.equal(files.has('frontend/src/views/Concert.vue'), true);
});
