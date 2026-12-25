// Opt-in real CLI smoke test. No developer checkout, remote or production credentials in the fixture.
import { mkdtempSync,rmSync,readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { initDemo } from '../src/local.js';
import { JobManager } from '../src/jobs/manager.js';
import { StudioAIClient } from '../src/claude.js';
import { runCodex } from '../src/codex.js';

const dir=mkdtempSync(join(tmpdir(),'twiiiins-smoke-'));
try {
  const {root,store}=initDemo(dir);
  const client=new StudioAIClient({repoRoot:root,codex:runCodex});
  const manager=new JobManager({store,client,worker:{repoRoot:root}});
  const read=()=>readFileSync(join(root,'frontend/src/views/Concert.vue'),'utf8');
  const original=read();
  const feature=process.argv.includes('--feature');
  const job=manager.create({username:'test'}, {prompt:feature?'공연 페이지에 검색창 하나를 추가해 줘. 공연명 또는 장소로 지난 공연과 예정 공연을 필터링하고, 빈 검색어로 원래 목록을 보여 줘. 영어와 독일어 지원.' : '공연 페이지 제목 h1에만 CSS로 글자 간격 3px을 지정해줘. 다른 부분은 유지해줘.',tags:[{source:'src/views/Concert.vue:4',label:'제목'}]});
  async function wait(status) {
    await manager.runs.get(job.id)?.done;
    console.log(job.status,job.problem,job.events.slice(-6).map(e=>e.detail));
    assert.equal(job.status,status);
  }
  await wait('PLAN_REVIEW');
  if(feature) console.log(job.plan.checks);
  const session=job.session;
  assert.ok(session);
  assert.equal(read(),original);
  manager.action(job,{action:'approve_plan',planId:job.plan.id});
  await wait('PREVIEW_READY');
  assert.equal(job.session,session);
  assert.notEqual(read(),original);
  console.log(job.validations.at(-1).checks);
  manager.action(job,{action:'cancel'});
  await wait('CANCELLED');
  assert.equal(read(),original);
  assert.equal(store.getLockStatus().locked,false);
} finally {
  rmSync(dir,{recursive:true,force:true,maxRetries:3});
}
