import { execFileSync } from 'node:child_process';
import { StudioAIError } from '../codex.js';

const repository = 'choichanwoo001/Twiiiins';
const url = 'https://github.com/' + repository;
const branch = 'aistudio';
const shaPattern = /^[a-f0-9]{40}$/;
const block = message => { throw new StudioAIError(409,message); };

function github(endpoint, body) {
  const args = ['api','--hostname','github.com','repos/'+repository+'/'+endpoint];
  if (body) args.push('--method','POST','--input','-');
  try {
    return JSON.parse(execFileSync('gh',args,{
      input:body ? JSON.stringify(body) : undefined, encoding:'utf8', windowsHide:true,
      timeout:20000,stdio:['pipe','pipe','pipe'],env:{...process.env,GH_PROMPT_DISABLED:'1'}
    }));
  } catch { throw new StudioAIError(502,'GitHub 연결과 전용 계정의 저장소 권한을 확인하고 다시 시도해 주세요.'); }
}

function publicSource(file) {
  return file==='frontend/src/composables/useWebsiteTranslation.js' ||
    (/^frontend\/src\/(?:views|components(?:\/common)?)\/[\w-]+\.vue$/.test(file) &&
      !/\/(?:Admin|Login|NewsletterAction|NewsletterDemo)\.vue$/i.test(file));
}

export class Publisher {
  constructor(repo,api=github) {
    this.repo=repo;
    this.api=api;
  }

  prepare(job,sha) {
    const repo=this.repo;
    if (!shaPattern.test(sha) || job.validations.at(-1)?.sha!==sha || job.checkpoints.at(-1)?.sha!==sha ||
        job.checkpoints.at(-1)?.verdict?.approved!==true) block('검증된 최신 버전만 요청할 수 있습니다.');
    for (const args of [['get-url','--all','origin'],['get-url','--push','--all','origin']]) {
      if (![url,url+'.git'].includes(repo.git('remote',...args).trim())) block('배포 저장소의 HTTPS 주소가 일치하지 않습니다.');
    }
    repo.clean(sha);
    if (repo.main()!==job.main) block('운영 코드가 변경되었습니다. 최신 버전에서 다시 검증해 주세요.');
    const files=repo.filesBetween(job.main,sha);
    if (!files.length || files.length!==job.changedFiles.length || files.some(f=>!publicSource(f)||!job.changedFiles.includes(f)))
      block('승인 범위 밖의 변경이 있거나 변경 내용이 없습니다.');
    const tree=repo.git('rev-parse',sha+'^{tree}').trim();
    // Publish only the approved tree with the pinned main parent, never the private checkpoint history.
    const commit=job.release?.commit || repo.git('commit-tree',tree,'-p',job.main,'-m','feat: Studio에서 검증한 공개 화면 수정').trim();
    if (!shaPattern.test(commit) || repo.git('rev-parse',commit+'^{tree}').trim()!==tree ||
        repo.git('show','-s','--format=%P',commit).trim()!==job.main) block('게시할 커밋이 승인본과 일치하지 않습니다.');
    repo.git('update-ref','refs/studio/releases/'+sha,commit);
    return {commit,sha,base:job.main};
  }

  confirmUnpublished(release) {
    const remote = this.repo.git('ls-remote','--heads','origin','refs/heads/'+branch).trim();
    if (remote) {
      const tip = remote.split(/\s/)[0];
      if (!shaPattern.test(tip) || this.repo.git('merge-base',tip,release.base).trim()!==tip)
        block('원격 aistudio 브랜치와 게시 상태를 개발자가 먼저 확인해 주세요.');
    }
    for (let page=1; ; page++) {
      const list = this.api('pulls?state=all&head=choichanwoo001:aistudio&base=main&per_page=100&page='+page);
      if (!Array.isArray(list) || list.some(pr=>pr.state==='open' || pr.head.sha===release.commit))
        block('기존 검토 요청을 먼저 확인해 주세요.');
      if (list.length<100) return true;
    }
  }

  submit(release) {
    const existing=this.api('pulls?state=all&head=choichanwoo001:aistudio&base=main&per_page=50');
    const prior=existing.find(pr=>pr.head.sha===release.commit);
    if (prior) return this.identify(prior,release);
    if (existing.some(pr=>pr.state==='open')) block('다른 검토 요청이 진행 중입니다.');
    if (this.repo.main()!==release.base) block('운영 버전이 바뀌었습니다. 새 검증이 필요합니다.');
    const remote=this.repo.git('ls-remote','--heads','origin','refs/heads/'+branch).trim().split(/\s/)[0];
    if (remote!==release.commit) {
      if (remote && !shaPattern.test(remote)) block('원격 브랜치를 확인할 수 없습니다.');
      // No force, tags, or main refspec. Git refuses a divergent remote branch.
      this.repo.git('-c','push.followTags=false','-c','remote.origin.mirror=false','push','--recurse-submodules=no','--no-follow-tags','origin',release.commit+':refs/heads/'+branch);
    }
    const pr=this.api('pulls',{
      title:'feat: Studio에서 승인한 공개 화면 변경',base:'main',head:branch,
      body:['## 📌 작업 내용','관리자가 미리보기에서 확인한 공개 화면 변경입니다.',
        '## ✅ 변경 사항','검증한 최종 파일만 포함합니다.',
        '## 🧪 테스트','- [x] Vite 빌드 및 화면 검사','- [x] 변경 범위와 완료 조건 검토',
        '## 💬 리뷰 포인트','필수 검사 통과와 변경 범위를 확인한 뒤 병합해 주세요.'].join('\n\n')
    });
    return this.identify(pr,release);
  }

  identify(pr,release) {
    if (!Number.isSafeInteger(pr.number) || pr.head.sha!==release.commit || pr.head.ref!==branch ||
        pr.head.repo?.full_name!==repository || pr.base.ref!=='main' || pr.base.repo?.full_name!==repository || (release.number && pr.number!==release.number)) block('검토 요청의 코드가 승인 버전과 다릅니다.');
    return {...release,number:pr.number,url:url+'/pull/'+pr.number};
  }

  status(release) {
    const pr=this.api('pulls/'+release.number);
    this.identify(pr,release);
    if (!pr.merged) {
      if (pr.state==='closed') return {stage:'CLOSED'};
      if (pr.base.sha!==release.base) return {stage:'STALE'};
      const checks=this.api('commits/'+release.commit+'/check-runs?filter=latest&per_page=100');
      const check=checks.check_runs.find(item=>item.name==='required' && item.app?.slug==='github-actions');
      return {stage:check?.conclusion==='success'?'REVIEW':check?.conclusion?'CI_FAILED':'CI'};
    }
    if (!shaPattern.test(pr.merge_commit_sha)) block('병합 커밋을 확인할 수 없습니다.');
    const merged=this.api('commits/'+pr.merge_commit_sha);
    if (merged.parents[0]?.sha!==release.base ||
        merged.commit.tree.sha!==this.repo.git('rev-parse',release.sha+'^{tree}').trim())
      block('병합 결과가 검증한 버전과 다릅니다. 개발자가 확인해야 합니다.');
    const runs=this.api('actions/workflows/deploy.yml/runs?event=push&branch=main&head_sha='+pr.merge_commit_sha);
    const run=runs.workflow_runs.find(r=>r.head_sha===pr.merge_commit_sha && r.head_branch==='main' && r.event==='push');
    return {stage:run?.conclusion==='success'?'DEPLOYED':run?.conclusion?'DEPLOY_FAILED':'DEPLOYING',
      merge:pr.merge_commit_sha,run:run?.id};
  }
}
