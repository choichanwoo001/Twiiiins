import { randomUUID } from 'node:crypto';
import { Publisher } from '../git/publish.js';
import { Workspace, digest } from '../git/workspace.js';
import { StudioAIError } from '../codex.js';
import { buildPreview, activatePreview } from '../preview.js';
import { verify } from '../validation/verify.js';
import { route, sources, guidance, plan, beforeWrite, review } from './policy.js';

const now = () => new Date().toISOString();
const conflict = message => { throw new StudioAIError(409,message); };
const message = (sender,text) => ({ id:randomUUID(),sender,text,at:now() });
const last = job => job.checkpoints.at(-1);
const errorText = e => e instanceof StudioAIError ? e.message : '처리를 완료하지 못했습니다. 저장소와 실행 환경을 확인해 주세요.';
const running = new Set(['PLANNING','IMPLEMENTING_AND_TESTING','RESTORING']);

export class JobManager {
  constructor({store,client,worker,publishEnabled=false,validate = verify,build = buildPreview}) {
    this.store = store;
    this.client = client;
    this.repo = new Workspace(worker.repoRoot);
    this.publisher = publishEnabled ? new Publisher(this.repo) : null;
    this.validate = validate;
    this.build = build;
    this.runs = new Map();
  }

  update(job,changes,detail) {
    this.store.updateJob(job.id,j=>{
      Object.assign(j,changes);
      if (detail) j.events.push({at:now(),detail});
    });
  }

  owner(id,user) {
    const job = this.store.getJob(id);
    if (!job?.workflow || job.owner!==user.username || this.store.getLockStatus().lock?.jobId!==id)
      conflict('현재 계정에서 진행 중인 작업을 확인해 주세요.');
    return job;
  }

  options(job,signal,independent=false) {
    return { signal, persistent:!independent, session:independent ? undefined : job.session,
      onEvent:(type,value)=>{
        if (signal.aborted || !running.has(job.status)) return;
        if (type==='session' && !independent) this.update(job,{session:value});
        if (type==='started') this.update(job,{},'Codex 응답 생성 중');
        if (type==='usage') this.update(job,{usage:{input:job.usage.input+value.input,output:job.usage.output+value.output}});
      }
    };
  }

  launch(job,operation,status,run) {
    if (this.runs.has(job.id)) conflict('현재 작업이 끝날 때까지 기다려 주세요.');
    const controller = new AbortController();
    const entry = {controller};
    this.runs.set(job.id,entry);
    const minutes = operation==='execute' ? job.routing.minutes : 5;
    const timeout = setTimeout(()=>controller.abort('timeout'), minutes*60000);
    this.update(job,{operation,status,problem:null,deadline:Date.now()+minutes*60000}, {
      plan:'변경 범위와 완료 조건 분석', execute:'승인한 계획으로 수정 시작', restore:'저장된 버전 복원',cancel:'작업 시작 버전으로 복구'
    }[operation]);
    entry.done = Promise.resolve().then(async()=>{
      controller.signal.throwIfAborted();
      await run(controller.signal);
    }).catch(err=>{
      let problem = errorText(err);
      if (controller.signal.aborted) problem = controller.signal.reason==='timeout' ? '시간 한도에 도달했습니다.' : '작업을 중단했습니다.';
      try { if (this.recover(job)) return; } catch (recovery) { problem = errorText(recovery); }
      this.update(job,{status:'PAUSED',problem},problem);
    }).finally(()=>{
      clearTimeout(timeout);
      this.runs.delete(job.id);
      this.store.appendAudit({event:job.status,jobId:job.id,actor:job.owner,operation});
    });
  }

  recover(job) {
    if (!job.pending) return;
    if (this.repo.head() !== job.pending.sha) {
      const sha = this.repo.committed(job.pending);
      const {slot} = job.pending.ready;
      this.finishSave(job,sha,()=>activatePreview(this.repo.root,slot));
      return true;
    }
    this.repo.rollback(job.pending);
    this.update(job,{pending:null},'마지막 검증 버전으로 복구');
  }

  create(actor,{prompt,tags=[],targetPage='/concerts'}) {
    this.validateInput(prompt,tags);
    if (typeof targetPage!=='string') conflict('대상 화면이 올바르지 않습니다.');
    const routing = route(prompt,tags,targetPage);
    const job = this.store.createJob({actor,prompt,pathType:routing.type==='feature'?'PATH_2_FEATURE':'PATH_1_UI',tags,targetPage});
    this.update(job,{workflow:1,aiProvider:'codex',routing,request:prompt,events:[],checkpoints:[],approvals:[],
      usage:{input:0,output:0},changedFiles:[],validations:[]});
    this.plan(job);
    return job;
  }

  validateInput(text,tags) {
    if (typeof text!=='string' || !text.trim() || text.length>4000 || !Array.isArray(tags) || tags.length>40 ||
      tags.some(t=>!t || typeof t!=='object' || JSON.stringify(t).length>4000))
      throw new StudioAIError(400,'요청은 1~4,000자로 작성하고 선택한 요소를 확인해 주세요.');
  }

  plan(job) {
    this.update(job,{reviewChecks:null,plan:null,planApproval:null,attempt:0,skills:null});
    if (job.routing.type==='review') {
      this.update(job,{status:'REVIEW_REQUIRED',reviewChecks:[
        '개발자가 대상 API와 데이터 변경 범위를 확인합니다.',
        '로그인 전후와 권한 없는 계정의 접근 거부를 검사합니다.',
        '테스트 DB에서 정상 요청과 잘못된 요청의 응답, 실패 시 원상 복구를 확인합니다.'
      ],problem:'데이터·서버·인증 관련 작업은 개발자 검토가 필요합니다. 공개 화면 변경으로 범위를 좁혀 주세요.'});
      return;
    }
    this.launch(job,'plan','PLANNING',async signal=>{
      this.recover(job);
      if (!last(job)) {
        const previous = this.store.listJobs().find(j=>j.workflow && j.checkpoints.length && ['CANCELLED','LOCAL_APPROVED','DEPLOYED'].includes(j.status));
        const {sha,main,synchronized} = this.repo.start(previous?.checkpoints.at(-1)?.sha,previous?.release?.merge);
        if (synchronized) {
          this.update(job,{},'최신 운영 버전으로 미리보기 동기화');
          const activate = await this.build(this.repo.root,{signal});
          signal.throwIfAborted();
          activate();
        }
        this.update(job,{main,checkpoints:[{sha,title:'작업 시작 전',at:now(),files:[]}]},'브랜치와 시작 버전 확인');
      }
      this.repo.clean(last(job).sha);
      const files = sources(this.repo,job);
      const result = await plan(this.client,job,files,this.options(job,signal));
      signal.throwIfAborted();
      this.repo.clean(last(job).sha);
      const current = {...result,id:randomUUID(),sha:last(job).sha};
      this.update(job,{plan:current,status:result.reviewReason?'REVIEW_REQUIRED':'PLAN_REVIEW',problem:result.reviewReason},
        '계획 작성 완료');
    });
  }

  execute(job) {
    this.launch(job,'execute','IMPLEMENTING_AND_TESTING',async signal=>{
      this.recover(job);
      const {sha} = job.plan;
      this.repo.clean(sha);
      if (!job.beforeReady) {
        this.update(job,{},'변경 전 화면 저장');
        await this.build(this.repo.root,{before:true,signal});
        signal.throwIfAborted();
        this.update(job,{beforeReady:true});
      }
      let failure = '';
      while (job.attempt<=job.routing.retries) {
        signal.throwIfAborted();
        this.repo.clean(sha);
        const files = sources(this.repo,job);
        if (digest(JSON.stringify([...files]))!==job.plan.source) conflict('계획 이후 원본이 변경되었습니다.');
        const skills = [...job.plan.skills,...(job.attempt ? ['debugging','recovery'] : [])];
        this.update(job,{attempt:job.attempt+1,skills},job.attempt?'수정안 다시 작성':'화면 수정안 작성');
        try {
          const gen = await this.client.generateCodePatches({job,files,userMessage:job.request,
            guidance:guidance(skills,job.plan.files)+'\nApproved plan: '+JSON.stringify(job.plan),
            buildError:failure,options:this.options(job,signal)});
          signal.throwIfAborted();
          if (gen.aiRiskFlag) {
            this.update(job,{status:'REVIEW_REQUIRED',problem:'위험한 변경이 감지되어 개발자 검토가 필요합니다.'},'고위험 변경 보류');
            return;
          }
          const changes = beforeWrite(job,gen);
          this.update(job,{},'별도 세션에서 변경 범위와 완료 조건 검토');
          const verdict = await review(this.client,job,gen,this.options(job,signal,true));
          signal.throwIfAborted();
          await this.save(job,changes,job.plan.summary,signal,{verdict,reply:gen.replyText,plan:job.plan,routing:job.routing});
          return;
        } catch (err) {
          if (this.recover(job)) return;
          if (signal.aborted || err.status!==422 || job.attempt>job.routing.retries) throw err;
          failure = 'The previous changes were rolled back. '+errorText(err);
          this.update(job,{},errorText(err));
        }
      }
      conflict('재시도 한도에 도달했습니다. 계획을 수정해 주세요.');
    });
  }

  async save(job,changes,title,signal,context,cancel=false) {
    const pending = this.repo.prepare(last(job).sha,changes);
    this.update(job,{pending},'수정 대상 확인');
    this.repo.apply(pending,changes);
    const inspected = {...job,plan:context.plan || {checks:[]},routing:context.routing || job.routing};
    const {activate,checks} = await this.validate(this.repo.root,inspected,signal,detail=>this.update(job,{},detail));
    signal.throwIfAborted();
    // Save validation evidence first. Git and the job database cannot share a transaction.
    const label = (job.operation==='execute'?'feat: ':'revert: ')+'Studio '+job.id+' 버전 '+job.checkpoints.length;
    const {plan,routing,verdict,reply} = context;
    const ready = {label,slot:activate.slot,title,checks,cancel,context:{plan,routing,verdict,reply}};
    this.update(job,{pending:{...pending,ready}});
    const sha = this.repo.commit(pending,label);
    this.finishSave(job,sha,activate);
  }

  finishSave(job,sha,activate) {
    const {title,checks,context,cancel} = job.pending.ready;
    const files = this.repo.filesBetween(job.checkpoints[0].sha,sha);
    const cp = {sha,title,at:now(),files,plan:context.plan,routing:context.routing,verdict:context.verdict};
    const validation = {sha,at:now(),checks:[...(context.verdict?['코드 검토와 완료 조건 확인']:[]),...checks]};
    activate();
    this.update(job,{pending:null,changedFiles:files,checkpoints:[...job.checkpoints,cp],validations:[...job.validations,validation],
      plan:context.plan || null,planApproval:null,attempt:0,problem:null,
      messages:[...job.messages,message('ai',context.reply || title)],status:cancel?'CANCELLED':'PREVIEW_READY'},
      cancel?'시작 버전 복구 완료':'검증한 화면 준비 완료');
  }

  restore(job,index,cancel=false) {
    if (!Number.isInteger(index) || index<0 || index>=job.checkpoints.length) conflict('저장된 버전을 선택해 주세요.');
    const target = job.checkpoints[index];
    this.launch(job,cancel?'cancel':'restore','RESTORING',async signal=>{
      this.recover(job);
      const sha = this.repo.clean(last(job).sha);
      const changes = this.repo.restoreMap(sha,target.sha,job.checkpoints.flatMap(v=>v.files));
      if (!changes.size) {
        this.update(job,{status:cancel?'CANCELLED':'PREVIEW_READY',plan:target.plan || null,planApproval:null},'이미 해당 버전입니다.');
        return;
      }
      await this.save(job,changes,'V'+index+' 복원',signal,target,cancel);
    });
  }

  action(job,body) {
    const action = body.action || 'feedback';
    if (job.release) {
      if (action==='release_status' && job.release.number) return this.release(job);
      if (action==='retry_pr' && !job.release.number && job.release.sha===body.sha) return this.release(job);
      if (action==='cancel' && (!job.release.number || job.release.stage==='CLOSED')) {
        const safe = job.release.number ? this.publisher?.status(job.release)?.stage==='CLOSED'
          : this.publisher?.confirmUnpublished(job.release);
        if (!safe) conflict('검토 요청이 종료되었는지 확인해 주세요.');
        this.update(job,{closedRelease:job.release,release:null},'병합하지 않은 요청 복구');
        return this.restore(job,0,true);
      }
      conflict('GitHub 검토 중인 버전은 변경할 수 없습니다.');
    }
    if (action==='pause') {
      const entry = this.runs.get(job.id);
      if (!entry) conflict('진행 중인 작업이 없습니다.');
      entry.controller.abort('pause');
      return;
    }
    if (this.runs.has(job.id)) conflict('작업을 먼저 중단해 주세요.');
    if (job.pending && this.recover(job) && (action==='resume' || job.status==='CANCELLED')) return;
    if (action==='cancel') {
      if (!last(job) || (!job.pending && job.checkpoints.length===1 && !job.changedFiles.length)) this.update(job,{status:'CANCELLED'});
      else this.restore(job,0,true);
    } else if (action==='restore') {
      this.restore(job,body.version);
    } else if (action==='feedback') {
      const tags = body.tags?.length ? body.tags : job.tags;
      this.validateInput(body.text,tags);
      this.recover(job);
      const request = job.status==='PLAN_REVIEW' ? job.request.slice(-4000)+'\n계획 수정 요청: '+body.text : body.text;
      const routing = route(request,tags,job.targetPage);
      job.messages.push({...message('user',body.text),tags});
      this.update(job,{request,routing,tags,designFeedbackRounds:job.designFeedbackRounds+1,problem:null});
      this.plan(job);
    } else if (action==='approve_plan') {
      if (job.status!=='PLAN_REVIEW' || !job.plan || body.planId!==job.plan.id) conflict('최신 계획을 다시 확인해 주세요.');
      this.repo.clean(job.plan.sha);
      const approval = {id:job.plan.id,at:now(),sha:job.plan.sha,actor:job.owner,plan:job.plan};
      this.update(job,{planApproval:approval,approvals:[...job.approvals,approval]},'계획 승인');
      this.execute(job);
    } else if (action==='resume' && job.status==='PAUSED') {
      this.recover(job);
      if (job.operation==='execute' && job.planApproval && job.attempt<=job.routing.retries) this.execute(job);
      else this.plan(job);
    } else if (action==='replan') {
      this.update(job,{session:null});
      this.plan(job);
    } else conflict('이 단계에서 수행할 수 없는 요청입니다.');
  }

  release(job) {
    if (!this.publisher) conflict('서버의 GitHub 검토 기능이 꺼져 있습니다.');
    try {
      let release = job.release;
      if (!release.number) {
        release = this.publisher.submit(release);
        this.update(job,{release,problem:null},'GitHub 검토 요청 등록');
      }
      const result = this.publisher.status(release);
      const status = result.stage==='DEPLOYED'?'DEPLOYED':'PR_PENDING';
      this.update(job,{status,problem:null,release:{...release,...result}});
      this.store.appendAudit({event:result.stage,jobId:job.id,number:release.number,actor:job.owner});
    } catch (err) {
      this.update(job,{problem:errorText(err)});
    }
  }

  approve(job,body) {
    const sha = last(job)?.sha;
    if (job.status!=='PREVIEW_READY' || !job.changedFiles.length || !sha || body.sha!==sha ||
        job.validations.at(-1)?.sha!==sha || !last(job).verdict?.approved) conflict('검증한 최신 수정 화면을 확인해 주세요.');
    this.repo.clean(sha);
    if (this.repo.main()!==job.main) {
      this.update(job,{status:'REVIEW_REQUIRED',problem:'운영 버전이 바뀌었습니다. 병합 및 재검증이 필요합니다.'});
      conflict(job.problem);
    }
    const approval = {at:now(),sha,actor:job.owner};
    if (this.publisher || body.publicPR) {
      if (!this.publisher || body.publicPR!==true) conflict('공개 검토 요청 여부를 다시 확인해 주세요.');
      const release = this.publisher.prepare(job,sha);
      this.update(job,{status:'PR_PENDING',approval,release},'공개 검토 요청 승인');
      this.store.appendAudit({event:'PR_APPROVED',jobId:job.id,...approval});
      return this.release(job);
    }
    this.update(job,{status:'LOCAL_APPROVED',approval,publishResult:{dryRun:true,pushed:false,commitSha:sha}},'로컬 승인 완료');
    this.store.appendAudit({event:'LOCAL_APPROVED',jobId:job.id,...approval});
  }
}
