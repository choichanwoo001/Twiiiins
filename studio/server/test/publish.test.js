import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { JobManager } from '../src/jobs/manager.js';
import { Publisher } from '../src/git/publish.js';
import { StudioStore } from '../src/store.js';

test('Approval pins a single public tree, survives uncertain PR creation, waits for exact deployment and syncs', t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'publish-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const store=new StudioStore(path.join(root,'data'));
  const manager=new JobManager({store,worker:{repoRoot:root}});
  const {repo}=manager;
  const git=repo.git.bind(repo);
  git('init','-b','main');
  const file='frontend/src/views/Home.vue';
  fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});
  fs.writeFileSync(path.join(root,'.gitignore'),'data/\n');
  const commit=value=>{
    fs.writeFileSync(path.join(root,file),value);
    git('add','.gitignore',file);
    git('commit','-m','test: 임시 저장');
    return git('rev-parse','HEAD').trim();
  };
  const main=commit('base');
  git('switch','-c','aistudio');
  commit('private');
  const sha=commit('approved');
  const actor={username:'studio-admin'};
  const job=store.createJob({actor,prompt:'private',pathType:'PATH_1_UI'});
  Object.assign(job,{main,events:[],workflow:1,status:'PREVIEW_READY',changedFiles:[file],checkpoints:[{sha:main},{sha,verdict:{approved:true}}],validations:[{sha}]});
  const project={full_name:'choichanwoo001/Twiiiins'};
  let pr,pushes=0,remote='',upstream=main,conclusion;
  repo.main=()=>upstream;
  repo.git=(...args)=>{
    if (args[0]==='remote') return 'https://github.com/'+project.full_name+'.git';
    if (args[0]==='ls-remote') return remote;
    if (args.includes('push')) {
      assert.equal(args.at(-1),job.release.commit+':refs/heads/aistudio');
      assert.ok(!args.includes('--force'));
      remote=job.release.commit;
      pushes++;
      return '';
    }
    return git(...args);
  };
  manager.publisher=new Publisher(repo,(endpoint,body)=>{
    if (endpoint.startsWith('pulls?')) return pr?[pr]:[];
    if (endpoint==='pulls') {
      assert.doesNotMatch(JSON.stringify(body),/private/);
      pr={state:'open',number:99,head:{sha:remote,ref:'aistudio',repo:project},base:{sha:main,ref:'main',repo:project}};
      throw Error('connection interrupted');
    }
    if (endpoint==='pulls/99') return pr;
    if (endpoint.includes('check-runs')) return {check_runs:[{app:{slug:'github-actions'},name:'required',conclusion:'success'}]};
    if (endpoint.startsWith('commits/')) return {parents:[{sha:main}],commit:{tree:{sha:git('rev-parse',sha+'^{tree}').trim()}}};
    if (endpoint.startsWith('actions/')) return {workflow_runs:[{head_sha:main,conclusion:'success',head_branch:'main',event:'push'},
      {head_sha:upstream,head_branch:'main',event:'push',conclusion}]};
    assert.fail(endpoint);
  });
  assert.throws(()=>manager.approve(job,{sha}));
  assert.throws(()=>manager.publisher.prepare({...job,changedFiles:['.env']},sha));
  manager.approve(job,{sha,publicPR:true});
  assert.equal(job.status,'PR_PENDING');
  assert.equal(new StudioStore(store.dataDir).getLockStatus().job.release.commit,remote);
  assert.equal(git('show','-s','--format=%P',remote).trim(),main);
  assert.equal(git('show',remote+':'+file),'approved');
  assert.throws(()=>manager.action(job,{action:'cancel'}));
  manager.action(job,{action:'retry_pr',sha});
  assert.equal(pushes,1);
  assert.equal(job.release.stage,'REVIEW');
  const refresh=()=>manager.action(job,{action:'release_status'});
  pr.state='closed';
  refresh();
  assert.equal(job.release.stage,'CLOSED');
  pr.merged=true;
  upstream=pr.merge_commit_sha=git('commit-tree',sha+'^{tree}','-p',main,'-m','feat: 병합').trim();
  refresh();
  assert.equal(job.release.stage,'DEPLOYING');
  conclusion='failure';
  refresh();
  assert.equal(job.release.stage,'DEPLOY_FAILED');
  assert.ok(store.getLockStatus().locked);
  conclusion='success';
  refresh();
  assert.equal(job.status,'DEPLOYED');
  assert.ok(!store.getLockStatus().locked);
  const sync=repo.start(sha,job.release.merge);
  assert.deepEqual(repo.filesBetween(sync.sha,upstream),[]);
  assert.equal(git('merge-base',upstream,sync.sha).trim(),upstream);
});

test('Cancellation before publication requires a confirmed absence of branch changes and PRs',()=>{
  const release={sha:'a'.repeat(40),commit:'b'.repeat(40),base:'c'.repeat(40)};
  const job={release,status:'PR_PENDING',events:[]};
  const manager=Object.create(JobManager.prototype);
  manager.store={updateJob:(_,change)=>change(job)};
  let restored=false;
  manager.restore=(_,i,cancel)=>{restored=i===0 && cancel;};
  let remote='',prs;
  manager.publisher=new Publisher({git:()=>remote},()=>{
    if (!prs) throw Error('offline');
    return prs;
  });
  const cancel=()=>manager.action(job,{action:'cancel'});
  assert.throws(cancel,/offline/);
  prs=[{state:'closed',head:{sha:release.commit}}];
  assert.throws(cancel);
  prs=[];
  remote=release.commit+' refs/heads/aistudio';
  assert.throws(cancel);
  assert.equal(restored,false);
  remote='';
  cancel();
  assert.equal(restored,true);
  assert.equal(job.release,null);
});
