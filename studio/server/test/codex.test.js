import { Workspace } from '../src/git/workspace.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StudioAuth } from '../src/auth.js';
import { PassThrough } from 'node:stream';
import { StudioStore } from '../src/store.js';
import { StudioWorker } from '../src/worker.js';
import { createStudioApp } from '../src/index.js';
import { chatMessages, runCodex, StudioAIError } from '../src/codex.js';

const file = 'frontend/src/views/Concert.vue';
const tags = [{ source: 'src/views/Concert.vue:1', label: '공연' }];
const patch = (find, replace) => ({ path: file, mode: 'replace', find, replace });

async function editFixture(t, replies, build = async () => {}) {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-edit-'));
  const target = path.join(repoRoot, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, '<template>공연</template>\r\n');
  fs.writeFileSync(path.join(repoRoot, 'frontend/src/views/Admin.vue'), 'private admin');
  fs.writeFileSync(path.join(repoRoot, '.env'), 'private key');
  const repo = new Workspace(repoRoot);
  fs.writeFileSync(path.join(repoRoot,'.gitignore'),'data/\n.env\n');
  repo.git('init','-b','main');
  repo.git('add','.gitignore','frontend');
  repo.git('commit','-m','test: 공연 페이지 준비');
  repo.git('branch','develop');
  repo.git('switch','-c','aistudio');
  const store = new StudioStore(path.join(repoRoot, 'data'));
  const worker = new StudioWorker({ repoRoot, runCommand: build, gitPushEnabled: false });
  const auth = new StudioAuth('test');
  const calls = [];
  const codex = async (messages, options) => {
    calls.push({ messages, ...options });
    if (options.outputSchema?.endsWith('plan.json')) {
      options.onEvent('session','00000000-0000-0000-0000-000000000001');
      return JSON.stringify({summary:'공연 제목 수정',steps:['제목 수정'],criteria:['제목 표시'],preserve:['공연 정보'],reviewReason:'',skills:[],checks:[]});
    }
    if (options.outputSchema?.endsWith('review.json')) return JSON.stringify({approved:true,criteria:[true],reason:''});
    const reply = replies.shift();
    if (typeof reply === 'number') throw new StudioAIError(reply, '실패');
    return Array.isArray(reply) ? JSON.stringify({ patches: reply, replyText: '수정안', aiRiskFlag: false }) : reply;
  };
  const app = createStudioApp({auth,store,worker,provider:'codex',codex,build:async()=>{},validate:async()=>{
    try { await build(); } catch { throw new StudioAIError(422,'빌드 실패'); }
    return {activate(){},checks:['빌드']};
  }});
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => {
    server.close();
    fs.rmSync(repoRoot, { recursive: true, force: true });
  });
  const token = auth.signSession({ username: 'editor', role: 'EDITOR' });
  async function send(body, route = '') {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/studio/jobs${route}`, {
      method: 'POST', headers: { Connection:'close', Cookie: auth.cookieHeader(token).split(';')[0], 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return { status: res.status, ...await res.json() };
  }
  const manager=app.locals.manager;
  async function settle(job) {
    await manager.runs.get(job.id)?.done;
    return store.getJob(job.id);
  }
  async function start(text='글씨 변경') {
    const first = await send({prompt:text,tags:[...tags,{source:'../.env'},{source:'src/views/Admin.vue'}]});
    assert.equal(first.status,201);
    return settle(first.job);
  }
  async function action(job,body) {
    const result=await send(body,'/'+job.id+'/messages');
    assert.equal(result.status,200,result.message);
    return settle(job);
  }
  const run=job=>action(job,{action:'approve_plan',planId:job.plan.id});
  return { calls, store, manager, send, start, action, run, repo, target, read: () => fs.readFileSync(target, 'utf8') };
}

test('Plan approval, revision, session continuity, exact version approval and no push',async t=>{
  let builds=0;
  const {start,send,run,action,calls,read,repo}=await editFixture(t,[
    [patch('공연','예정 공연')],[patch('예정 공연','예정 공연 $&')]
  ],async()=>builds++);
  const job=await start();
  const url='/'+job.id;
  assert.equal(job.status,'PLAN_REVIEW');
  assert.equal(read(),'<template>공연</template>\r\n');
  assert.equal((await send({prompt:'다른 작업'})).status,409);
  assert.equal((await send({action:'approve_plan',planId:'stale'},url+'/messages')).status,409);
  await run(job);
  assert.equal(job.status,'PREVIEW_READY',job.problem);
  assert.deepEqual(job.changedFiles,[file]);
  assert.equal(read(),'<template>예정 공연</template>\r\n');
  assert.equal(calls[1].session,job.session);
  assert.equal(calls[2].session,undefined);
  assert.doesNotMatch(JSON.stringify(calls),/private admin|private key/);
  const first=job.checkpoints.at(-1).sha;
  await action(job,{text:'기호도 붙여줘',tags});
  assert.equal(job.status,'PLAN_REVIEW');
  await run(job);
  assert.equal(read(),'<template>예정 공연 $&</template>\r\n');
  assert.equal(job.designFeedbackRounds,1);
  assert.equal(job.messages.length,4);
  assert.match(calls[4].messages.at(-1).content,/<template>예정 공연/);
  assert.equal(builds,2);
  assert.equal((await send({sha:first},url+'/approve-preview')).status,409);
  const approved=await send({sha:job.checkpoints.at(-1).sha},url+'/approve-preview');
  assert.equal(approved.job.status,'LOCAL_APPROVED');
  assert.equal(approved.job.publishResult.pushed,false);
  assert.equal(approved.lock.locked,false);
  assert.equal(repo.git('rev-parse','main'),repo.git('rev-parse','develop'));
  assert.equal((await send({},url+'/cancel')).status,409);
});

test('Invalid, empty and out-of-scope edits pause without writing; explicit cancellation releases lock',async t=>{
  const {start,action,store,run,read}=await editFixture(t,[
    429,'not json',[],[],...[1,2].map(()=>[patch('공연','A'), {...patch('A','B'),path:'frontend/src/views/Admin.vue'}]),
    ...[1,2].map(()=>[{path:file,mode:'write',content:'bad'}])
  ]);
  for (let i=0;i<5;i++) {
    const job=await start();
    await run(job);
    assert.equal(job.status,'PAUSED');
    assert.equal(read(),'<template>공연</template>\r\n');
    assert.equal(store.getLockStatus().locked,true);
    await action(job,{action:'cancel'});
    assert.equal(store.getLockStatus().locked,false);
  }
});

test('Failed revision restores last verified version; version restoration and cancellation change real files',async t=>{
  let builds=0;
  const {start,run,action,read,repo}=await editFixture(t,[
    [patch('공연','A')],[patch('A','B')],[patch('A','B2')],[patch('A','C')]
  ],async()=>{if ([2,3].includes(++builds)) throw Error('private error');});
  const original=read();
  const job=await start();
  await run(job);
  await action(job,{text:'제목 변경'});
  await run(job);
  assert.equal(job.status,'PAUSED');
  assert.match(read(),/>A</);
  assert.equal(job.checkpoints.length,2);
  await action(job,{text:'글자 변경'});
  await run(job);
  assert.match(read(),/>C</);
  await action(job,{action:'restore',version:1});
  assert.match(read(),/>A</);
  assert.equal(job.checkpoints.length,4);
  await action(job,{action:'cancel'});
  assert.equal(read(),original);
  assert.equal(job.status,'CANCELLED');
  assert.equal(repo.git('diff','main','HEAD'),'');
});

test('Failed build rolls back before one automatic retry and keeps logs private',async t=>{
  let builds=0;
  const {start,run,calls,read}=await editFixture(t,[
    [patch('공연','first')],[patch('공연','fixed')]
  ],async()=>{if (++builds===1) throw Error('private diagnostic');});
  const job=await start();
  await run(job);
  assert.equal(builds,2);
  assert.match(calls[3].messages[0].content,/rolled back/);
  assert.doesNotMatch(JSON.stringify(calls),/private diagnostic/);
  assert.match(read(),/fixed/);
});

test('Dirty files and main branch are preserved, sensitive changes never reach Codex',async t=>{
  const {start,action,repo,read,target,calls}=await editFixture(t,[]);
  const job=await start('관리자 로그인 추가');
  assert.equal(job.status,'REVIEW_REQUIRED');
  await action(job,{action:'cancel'});
  repo.git('switch','main');
  const onMain=await start();
  assert.equal(onMain.status,'PAUSED');
  await action(onMain,{action:'cancel'});
  repo.git('switch','aistudio');
  fs.writeFileSync(target,'external');
  const dirty=await start();
  assert.equal(dirty.status,'PAUSED');
  assert.equal(read(),'external');
  assert.equal(calls.length,0);
});

test('Restart preserves lock and recovers only hash-matched pending changes',async t=>{
  const {repo,start,store,read}=await editFixture(t,[]);
  const original=read();
  const job=await start();
  const files=new Map([[file,'interrupted']]);
  const pending=repo.prepare(job.checkpoints[0].sha,files);
  store.updateJob(job.id,j=>Object.assign(j,{pending,status:'IMPLEMENTING_AND_TESTING'}));
  repo.apply(pending,files);
  const reboot=new StudioStore(store.dataDir);
  const saved=reboot.getLockStatus(Date.now()+48*3600000).job;
  assert.equal(saved.status,'PAUSED');
  repo.rollback(saved.pending);
  assert.equal(read(),original);
});

test('Migration imports legacy jobs and audit exactly once and preserves source files',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-import-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const input=JSON.stringify({activeCodeLock:null,jobs:{legacy:{id:'legacy',status:'CANCELLED'}}});
  fs.writeFileSync(path.join(dir,'studio-state.json'),input);
  fs.writeFileSync(path.join(dir,'audit-logs.jsonl'),'{"event":"legacy"}\n');
  assert.equal(new StudioStore(dir).getJob('legacy').status,'CANCELLED');
  assert.equal(new StudioStore(dir).listAuditLogs().length,1);
  assert.equal(fs.readFileSync(path.join(dir,'studio-state.json'),'utf8'),input);
});

test('Authenticated chat sends only recent turns and element labels, without accessing edit jobs', async (t) => {
  const auth = new StudioAuth('test-secret');
  const token = auth.signSession({ username: 'editor', role: 'EDITOR' });
  const calls = [];
  const codex = async messages => {
    calls.push(messages);
    return '답변';
  };
  const app = createStudioApp({ auth, store: {}, provider: 'codex', codex });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const send = (body, signedIn = true, headers = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/studio/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: signedIn ? auth.cookieHeader(token).split(';')[0] : '', ...headers },
    body: JSON.stringify(body)
  });
  assert.equal((await send({ text: 'hello' }, false)).status, 401);
  assert.equal((await send({ text: '  ' })).status, 400);
  assert.equal((await send({ text: 'hello', history: [{ role: 'system', content: 'test' }] })).status, 400);
  for (const headers of [{ Origin: 'https://outside.example' }, { 'X-Forwarded-For': '203.0.113.9' }, { Forwarded: 'for=unknown' }]) {
    assert.equal((await send({ text: 'hello' }, true, headers)).status, 403);
  }
  assert.equal(calls.length, 0);
  const history = Array.from({ length: 7 }, (_, i) => ({ question: 'Q' + i, answer: 'A' + i }));
  const result = await send({
    text: '어떤 색이 좋을까?', history, labels: ['제목'],
    tags: [{ source: 'private.vue' }], model: 'paid/model'
  });
  assert.deepEqual(await result.json(), { reply: '답변' });
  assert.equal(calls.length, 1);
  const [messages] = calls;
  assert.doesNotMatch(JSON.stringify(messages), /private.vue|paid\/model/);
  assert.equal(messages.length, 14);
  assert.equal(messages[0].role, 'system');
  assert.deepEqual(messages[1], { role: 'user', content: 'Q1' });
  assert.deepEqual(messages.at(-2), { role: 'assistant', content: 'A6' });
  assert.deepEqual(messages.at(-1), { role: 'user', content: '선택한 요소: 제목\n질문: 어떤 색이 좋을까?' });
});

test('CLI uses stdin, a read-only sandbox and a schema only for edits', async () => {
  const prompt = '한글 "quotes" && echo nope';
  for (const edit of [false, true]) {
    const execute = (command, args, opts, done) => {
      assert.equal(opts.shell, false);
      assert.equal(opts.env.OPENAI_API_KEY, undefined);
      assert.equal(opts.env.STUDIO_SESSION_SECRET, undefined);
      assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
      assert.ok(args.includes('--ephemeral') && args.includes('--ignore-user-config'));
      assert.equal(args.includes('--output-schema'), edit);
      assert.equal(args.at(-1), '-');
      assert.ok(!args.join(' ').includes('echo nope'));
      const stdin = new PassThrough();
      stdin.on('data', buf => {
        assert.ok(buf.toString().includes(JSON.stringify(prompt)));
        done(null, [
          { type: 'item.completed', item: { type: 'agent_message', phase: 'commentary', text: 'private' } },
          { type: 'item.completed', item: { type: 'agent_message', phase: 'final_answer', text: ' 완료 ' } },
          { type: 'turn.completed' }
        ].map(e => JSON.stringify(e)).join('\n'), '');
      });
      return { stdin };
    };
    assert.equal(await runCodex(chatMessages({ text: prompt }), { edit, execute }), '완료');
  }
});

test('CLI errors, timeout and broken streams fail closed without leaking diagnostics', async () => {
  assert.throws(() => chatMessages({ text: 'a'.repeat(4001) }), { status: 400 });
  for (const [error, data, status] of [
    [{ code: 'ENOENT' }, '', 503], [{ killed: true }, '', 504],
    [{}, 'usage limit', 429], [{}, '401 Unauthorized', 503], [{}, 'failure', 502],
    [null, '{"type":"turn.failed"}', 502], [null, 'not-json', 502],
    [null, '{"type":"item.completed","item":{"type":"agent_message","text":"incomplete"}}', 502]
  ]) {
    const execute = (_cmd, _args, _opts, done) => {
      done(error, data, 'sensitive');
      return { stdin: new PassThrough() };
    };
    await assert.rejects(runCodex([], { execute }), err => {
      assert.equal(err.status, status);
      assert.doesNotMatch(err.message, /sensitive|incomplete/);
      return true;
    });
  }
});

test('Interrupt aborts an in-flight edit, keeps the lock and allows an explicit resume',async t=>{
  const {start,manager,store,read}=await editFixture(t,[]);
  const job=await start();
  const original=read();
  let started;
  const pending=new Promise(resolve=>{started=resolve;});
  const saved=manager.client.codex;
  manager.client.codex=async (_messages,{signal})=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    started();
  });
  manager.action(job,{action:'approve_plan',planId:job.plan.id});
  await pending;
  const done=manager.runs.get(job.id).done;
  manager.action(job,{action:'pause'});
  await done;
  assert.equal(read(),original);
  assert.equal(job.status,'PAUSED');
  assert.equal(store.getLockStatus().locked,true);
  manager.client.codex=(messages,options)=>options.edit ? JSON.stringify({patches:[patch('공연','재개')],aiRiskFlag:false}) : saved(messages,options);
  manager.action(job,{action:'resume'});
  await manager.runs.get(job.id).done;
  assert.equal(job.status,'PREVIEW_READY');
  assert.match(read(),/재개/);
});

test('Changing main after preview invalidates approval and keeps the work private',async t=>{
  const {start,run,send,repo}=await editFixture(t,[[patch('공연','변경')]]);
  const job=await start();
  await run(job);
  const sha=repo.head();
  const next=repo.git('commit-tree','main^{tree}','-p','main','-m','test: 운영 이력 변경').trim();
  repo.git('update-ref','refs/heads/main',next);
  assert.equal((await send({sha},'/'+job.id+'/approve-preview')).status,409);
  assert.equal(job.status,'REVIEW_REQUIRED');
  assert.equal(repo.head(),sha);
  assert.equal(job.approval,undefined);
});

test('Resume completes a validated Git checkpoint after interruption before SQLite save',async t=>{
  const {manager,repo,start,store,target,read}=await editFixture(t,[]);
  const job=await start();
  const dir=path.join(repo.root,'frontend/dist-studio');
  fs.appendFileSync(path.join(repo.root,'.git/info/exclude'),'\n/frontend/dist-studio/\n');
  fs.mkdirSync(path.join(dir,'b'),{recursive:true});
  fs.writeFileSync(path.join(dir,'b/index.html'),'verified');
  const edits=new Map([[file,read().replace('공연','수정')]]);
  const pending=repo.prepare(repo.head(),edits);
  const ready={label:'feat: Studio '+job.id+' 버전 1',slot:'b',checks:['검증'],title:'제목',context:{plan:job.plan,verdict:{approved:true}}};
  store.updateJob(job.id,j=>Object.assign(j,{pending:{...pending,ready},status:'IMPLEMENTING_AND_TESTING',operation:'execute'}));
  repo.apply(pending,edits);
  const sha=repo.commit(pending,ready.label);
  manager.store=new StudioStore(store.dataDir);
  const saved=manager.store.getLockStatus().job;
  const good=read();
  fs.writeFileSync(target,'external');
  assert.throws(()=>manager.action(saved,{action:'resume'}));
  assert.equal(read(),'external');
  fs.writeFileSync(target,good);
  assert.throws(()=>repo.committed({...saved.pending,entries:[{file,after:'different'}]}));
  manager.action(saved,{action:'resume'});
  assert.equal(saved.status,'PREVIEW_READY');
  assert.equal(saved.pending,null);
  assert.equal(saved.checkpoints.at(-1).sha,sha);
  assert.equal(saved.validations.at(-1).sha,sha);
  assert.equal(fs.readFileSync(path.join(dir,'current'),'utf8'),'b');
  manager.action(saved,{action:'cancel'});
  await manager.runs.get(saved.id).done;
  assert.equal(saved.status,'CANCELLED');
  assert.equal(manager.store.getLockStatus().locked,false);
});
