import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hookArgs, nativeHooks } from '../src/codex/hooks.js';
import { route, beforeWrite, review, guidance } from '../src/jobs/policy.js';
import { runCodex } from '../src/codex.js';
import { PassThrough } from 'node:stream';

test('Skills and budgets follow request type. Protected changes require developer review',()=>{
  const classify=text=>route(text,[],'/concerts');
  assert.equal(classify('제목 색상 변경').minutes,5);
  assert.equal(classify('공연 검색 기능').minutes,45);
  assert.equal(classify('결제 기능 추가').type,'review');
  assert.equal(classify('API 변경').type,'review');
  assert.ok(classify('오류 수정').skills.includes('debugging'));
  assert.match(guidance(classify('디자인 변경').skills,[]),/studio-design/);
  assert.throws(()=>route('페이지 변경',[],'/admin'));
});

test('Unsafe proposals fail before writing; all criteria must pass independent review',async()=>{
  const file='frontend/src/views/Home.vue';
  const job={plan:{id:'a',files:[file],criteria:['one','two']},planApproval:{id:'a'}};
  const propose=replace=>beforeWrite(job,{patches:[{path:file,mode:'replace',find:'ok',replace}],fileMap:new Map([[file,'ok']])});
  assert.throws(()=>propose("fetch('/api/users')"));
  assert.throws(()=>propose("t('Missing translation')"));
  assert.equal(propose('fine').get(file),'fine');
  await assert.rejects(review({codex:async()=>JSON.stringify({approved:true,criteria:[true,false]})},job,{fileMap:new Map()},{}));
});

test('Native hook must exactly match dedicated configuration and denies tool calls without reflecting input',t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'studio-hooks-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const env={CODEX_HOME:home,STUDIO_CODEX_NATIVE_HOOKS:'true'};
  assert.deepEqual(hookArgs({}),['--disable','hooks']);
  assert.throws(()=>hookArgs(env));
  fs.writeFileSync(path.join(home,'hooks.json'),JSON.stringify(nativeHooks()));
  assert.deepEqual(hookArgs(env),['--enable','hooks']);
  const result=execFileSync(process.execPath,[fileURLToPath(new URL('../src/codex/reject-tool.js',import.meta.url))],{input:'private',encoding:'utf8'});
  assert.equal(JSON.parse(result).hookSpecificOutput.permissionDecision,'deny');
  assert.doesNotMatch(result,/private/);
});

test('Resume uses a specific saved ID, retains read-only sandbox, filters streamed events',async()=>{
  const session='00000000-0000-0000-0000-000000000001';
  const events=[];
  const execute=(_bin,args,_options,done)=>{
    assert.equal(args[args.indexOf('resume')+1],session);
    assert.equal(args[args.indexOf('--sandbox')+1],'read-only');
    for (const flag of ['--ephemeral','--last','--no-subagents','--no-read-memories']) assert.ok(!args.includes(flag));
    const stdin=new PassThrough(),stdout=new PassThrough();
    const data=[{type:'turn.started'},{type:'item.completed',item:{type:'agent_message',text:'answer'}},
      {type:'turn.completed',usage:{input_tokens:14,output_tokens:3}}].map(e=>JSON.stringify(e)+'\n').join('');
    stdin.on('data',()=>{stdout.write(data.slice(0,8));stdout.end(data.slice(8));done(null,data,'');});
    return {stdin,stdout};
  };
  assert.equal(await runCodex([],{session,execute,onEvent:(...e)=>events.push(e)}),'answer');
  assert.deepEqual(events,[['started'],['usage',{input:14,output:3}]]);
});
