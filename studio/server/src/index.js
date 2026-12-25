import { JobManager } from './jobs/manager.js';
import express from 'express';
import crypto from 'node:crypto';
import { loadAuth } from './access.js';
import { createPreview, serveStudio } from './preview.js';
import { requireAuth, requireDeveloper } from './auth.js';
import { StudioStore, MAX_LOOP_TURNS } from './store.js';
import { classifyIntent, evaluateDestructiveGuardrail } from './guardrail.js';
import { StudioAIClient, buildStandalonePrototypeHtml } from './claude.js';
import { chatMessages, runCodex, loadProvider, StudioAIError } from './codex.js';
import { TelegramNotifier } from './telegram.js';
import { StudioWorker, applyFilePatches } from './worker.js';

export function createStudioApp({
  store = new StudioStore(),
  auth = loadAuth(),
  claude,
  provider = loadProvider(),
  codex = runCodex,
  validate, build, previewUrl,
  telegram = new TelegramNotifier(),
  worker = new StudioWorker({ repoRoot: process.env.STUDIO_REPO_DIR || undefined })
} = {}) {
  const app = express();
  app.set('case sensitive routing',true);
  const admin = auth.mode === 'admin';
  const access = auth.mode === 'cloudflare' || admin;
  app.disable('x-powered-by');
  if (access && (provider !== 'codex' || worker.gitPushEnabled)) {
    throw new Error('Access mode requires codex and disabled Git push.');
  }
  const publishEnabled = access && auth.aiEnabled && process.env.STUDIO_PR_ENABLED==='true' && process.env.NODE_ENV==='production';
  const client = claude ?? new StudioAIClient({
    repoRoot: worker.repoRoot, codex: provider === 'codex' ? codex : null
  });
  if (!access) {
    // A loopback proxy alone is not proof that a request came from this PC.
    app.use((req, res, next) => {
      const host = req.get('host');
      const origin = req.get('origin');
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
          !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host) ||
          (origin && origin !== 'http://' + host && origin !== 'https://' + host) ||
          Object.keys(req.headers).some(key => /^(forwarded$|x-forwarded-|cf-connecting-ip$|x-real-ip$)/.test(key))) {
        return res.status(403).json({ error: 'LOCAL_ONLY', message: '로컬 Studio는 이 PC에서만 사용할 수 있습니다.' });
      }
      next();
    });
  }
  app.get('/health', (req, res) => {
    if (admin && (req.hostname !== '127.0.0.1' || req.get('x-forwarded-proto'))) return res.sendStatus(404);
    res.json({ status: 'ok', service: 'twiiiins-studio', authMode: auth.mode || 'local' });
  });
  if (admin) app.post('/__session',express.text({limit:'128b'}));
  app.use(auth.middleware());
  if (access) {
    const preview = createPreview(worker.repoRoot);
    app.use((req, res, next) => req.isPreview ? preview(req, res, () => res.sendStatus(404)) : next());
  }
  app.use(express.json({ limit: '2mb' }));

  app.post('/api/studio/auth/login', async (req, res) => {
    if (access && !admin) return res.status(403).json({ error: 'PASSWORD_LOGIN_DISABLED' });
    const { username, password } = req.body || {};
    let user;
    try { user = await auth.authenticate(username,password); }
    catch (err) {
      if (err.status === 429) return res.status(429).json({error:'RATE_LIMITED',message:err.message});
      throw err;
    }
    if (!user) {
      return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: '아이디 또는 비밀번호가 올바르지 않습니다.' });
    }
    const token = auth.signSession(user);
    res.setHeader('Set-Cookie', auth.cookieHeader(token));
    store.appendAudit({ event: 'LOGIN', actor: user.username, role: user.role });
    return res.json({ user });
  });

  app.post('/api/studio/auth/logout', (req, res) => {
    if (access && !admin) return res.json({ logoutUrl: '/cdn-cgi/access/logout' });
    res.setHeader('Set-Cookie', auth.cookieHeader('', true));
    return res.json({ ok: true });
  });

  app.get('/api/studio/auth/me', (req, res) => {
    if (!req.studioUser) return res.status(401).json({ error: 'UNAUTHORIZED' });
    if (!access) return res.json({ user: req.studioUser, mode: 'local', previewUrl });
    return res.json({
      mode: auth.mode, user: { ...req.studioUser, email: auth.email },
      ...(admin && {previewTicket:auth.ticket()}),
      expiresAt: req.accessExpires * 1000, previewUrl: 'https://' + auth.preview
    });
  });

  if (access && !auth.aiEnabled) {
    app.post(/^\/api\/studio\/(chat|jobs|lock)(\/.*)?$/i, (_req, res) =>
      res.status(503).json({ error: 'AI_DISABLED', message: '서버 AI 연결이 아직 설정되지 않았습니다.' }));
  }

  // Read-only chat never creates a job, takes an edit lock or executes model output.
  app.post('/api/studio/chat', requireAuth, async (req, res) => {
    try {
      if (client.provider !== 'codex') throw new StudioAIError(503, 'AI 채팅은 로컬 Codex 모드에서 사용할 수 있습니다.');
      const reply = await client.codex(chatMessages(req.body || {}));
      return res.json({ reply });
    } catch (err) {
      return aiFailure(res, err);
    }
  });

  function lockStatus() {
    const status = store.getLockStatus();
    return {...status,job:status.job ? sanitizeJobForRole(status.job,'EDITOR') : null};
  }

  // --- Lock status & Developer force-unlock ---
  app.get('/api/studio/lock', requireAuth, (_req, res) => {
    return res.json(lockStatus());
  });

  app.post('/api/studio/lock/force-unlock', requireDeveloper, async (req, res) => {
    if (store.getLockStatus().job?.workflow) throw new StudioAIError(409,'직접 잠금 해제 대신 작업을 취소해 주세요.');
    const unlocked = store.forceUnlock(req.studioUser, req.body?.reason);
    return res.json({ unlocked: !!unlocked, jobId: unlocked?.id || null });
  });

  // --- Jobs lifecycle ---
  app.get('/api/studio/jobs', requireAuth, async (req, res) => {
    const jobs = store.listJobs().map((j) => sanitizeJobForRole(j, req.studioUser.role));
    return res.json({ jobs, lock: lockStatus(), editProvider: access && !auth.aiEnabled ? null : client.provider, aiDisabled: access && !auth.aiEnabled, publishEnabled, workflow: client.provider === 'codex', previewUrl });
  });

  app.get('/api/studio/jobs/:id', requireAuth, (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'NOT_FOUND' });
    return res.json({ job: sanitizeJobForRole(job, req.studioUser.role) });
  });

  function aiFailure(res, err) {
    if (err instanceof StudioAIError) return res.status(err.status).json({ error: 'AI_ERROR', message: err.message });
    return res.status(502).json({ error: 'AI_ERROR', message: 'AI 요청에 실패했습니다. 설정을 확인한 뒤 다시 시도해 주세요.' });
  }

  if (client.provider === 'codex') {
    const manager = new JobManager({store,client,worker,validate,build,publishEnabled});
    app.locals.manager = manager;
    const reply = (req,res,job) => res.json({job:sanitizeJobForRole(job,req.studioUser.role),lock:lockStatus()});
    app.post('/api/studio/jobs',requireAuth,(req,res)=>{
      const job = manager.create(req.studioUser, req.body || {});
      return reply(req,res.status(201),job);
    });
    app.post('/api/studio/jobs/:id/:action',requireAuth,(req,res)=>{
      const {id,action} = req.params;
      const body = req.body || {};
      const old = store.getJob(id);
      if (!old) return res.status(404).json({error:'NOT_FOUND'});
      if (!old.workflow && action==='cancel' && old.owner===req.studioUser.username && store.getLockStatus().lock?.jobId===id) {
        store.updateJob(id,j=>{j.status='CANCELLED';});
        return reply(req,res,old);
      }
      const job = manager.owner(id,req.studioUser);
      if (action==='approve-preview') manager.approve(job,body);
      else if (action==='cancel') manager.action(job,{action:'cancel'});
      else if (action==='messages') manager.action(job,body);
      else throw new StudioAIError(409,'현재 사용할 수 없는 작업입니다.');
      return reply(req,res,job);
    });
  }

  async function executeLiveCodePatches(job, userMessage) {
    const gen = await client.generateCodePatches({ job, userMessage });
    if (gen.mockMode || !gen.patches.length) return null;

    store.updateJob(job.id, (j) => {
      j.status = 'IMPLEMENTING_AND_TESTING';
    });

    // Legacy provider remains local. It must never edit the production checkout.
    const { Workspace } = await import('./git/workspace.js');
    new Workspace(worker.repoRoot).clean();
    const changedFiles = applyFilePatches(worker.repoRoot, gen.patches);
    const gate = await worker.runQualityGate({
      pathType: job.pathType,
      changedFiles,
      aiRiskFlag: gen.aiRiskFlag,
      aiRiskReason: gen.aiRiskReason,
      selfFix: async ({ error }) => {
        const retryGen = await client.generateCodePatches({ job, userMessage, buildError: error });
        if (retryGen.patches?.length) {
          applyFilePatches(worker.repoRoot, retryGen.patches);
        }
      }
    });

    if (!gate.ok) {
      store.updateJob(job.id, (j) => {
        j.status = 'ESCALATED';
        j.escalationReason = gate.error;
      });
      store.appendAudit({ event: 'QUALITY_GATE_FAILED', jobId: job.id, error: gate.error });
      await telegram.send('DEV_URGENT', {
        jobId: job.id,
        title: '자동 빌드·품질 검사 3회 초과 실패',
        body: gate.error
      });
      return { escalated: true, error: gate.error };
    }

    return {
      escalated: false,
      replyText: gen.replyText,
      changedFiles: gate.changedFiles,
      guardrail: gate.guardrail,
      technicalSpec: gen.technicalSpec
    };
  }

  app.post('/api/studio/jobs', requireAuth, async (req, res) => {
    const { prompt = '', tags = [], targetPage = '/concerts' } = req.body || {};
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000) {
      return res.status(400).json({ error: 'PROMPT_REQUIRED', message: '수정하고 싶은 내용을 입력해 주세요.' });
    }
    if (!Array.isArray(tags) || tags.some(t => !t || typeof t !== 'object')) {
      return res.status(400).json({ error: 'INVALID_TAGS' });
    }
    const routing = classifyIntent({ text: prompt, tags });
    const primaryPath = routing.subPaths[0];
    let job;
    try {
      job = store.createJob({
        actor: req.studioUser,
        prompt: String(prompt).trim(),
        pathType: primaryPath,
        tags,
        targetPage
      });

      job.aiProvider = client.provider;
      if (primaryPath === 'PATH_1_UI') {
        const liveResult = await executeLiveCodePatches(job, prompt);
        if (liveResult) {
          if (!liveResult.escalated) {
            store.updateJob(job.id, (j) => {
              j.routing = routing;
              j.status = 'PREVIEW_READY';
              j.changedFiles = liveResult.changedFiles;
              j.guardrail = liveResult.guardrail;
              j.technicalSpec = liveResult.technicalSpec;
              j.messages.push({ id: crypto.randomUUID(), sender: 'ai', text: liveResult.replyText, at: new Date().toISOString() });
            });
          }
          return res.status(201).json({
            job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role),
            lock: lockStatus()
          });
        }
      }

      const ai = await client.generateStepResponse({ job, userMessage: prompt });
      const guardrail = evaluateDestructiveGuardrail({
        changedFiles: ai.changedFiles || [],
        dbAction: ai.dbAction || null,
        affectedRecordCount: ai.affectedRecordCount || 0,
        aiRiskFlag: !!ai.aiRiskFlag
      });

      store.updateJob(job.id, (j) => {
        j.routing = routing;
        j.status = ai.nextStatus || j.status;
        j.technicalSpec = ai.technicalSpec || j.technicalSpec;
        if (ai.glossaryCandidates) j.glossaryCandidates = ai.glossaryCandidates;
        j.guardrail = guardrail;
        j.messages.push({
          id: crypto.randomUUID(),
          sender: 'ai',
          text: ai.replyText,
          chips: ai.chips || null,
          at: new Date().toISOString()
        });
      });

      return res.status(201).json({
        job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role),
        lock: lockStatus()
      });
    } catch (err) {
      if (err.statusCode === 409) {
        return res.status(409).json({ error: err.code, message: err.message, activeJobId: err.activeJobId });
      }
      if (job && !['CANCELLED', 'EXPIRED', 'ESCALATED'].includes(job.status)) {
        store.updateJob(job.id, j => { j.status = 'CANCELLED'; });
        store.appendAudit({ event: 'AI_REQUEST_FAILED', jobId: job.id });
      }
      return aiFailure(res, err);
    }
  });

  // Follow-up message inside active job thread (enforces 5-turn limit for Path 2 clarify/prototype)
  app.post('/api/studio/jobs/:id/messages', requireAuth, async (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'NOT_FOUND' });

    const { text = '', action = 'feedback', tags = null } = req.body || {};
    const now = new Date().toISOString();

    if (job.aiProvider && job.aiProvider !== client.provider) {
      return res.status(409).json({ error: 'PROVIDER_CHANGED', message: 'AI 설정이 바뀌었습니다. 이전 작업을 취소하고 새 작업을 시작해 주세요.' });
    }
    if (typeof text !== 'string' || text.length > 4000) {
      return res.status(400).json({ error: 'INVALID_TEXT', message: '요청을 4,000자 이내로 입력해 주세요.' });
    }
    if (job.status === 'IMPLEMENTING_AND_TESTING') {
      return res.status(409).json({ error: 'EDIT_BUSY', message: '진행 중인 수정을 기다려 주세요.' });
    }
    // Advance from CLARIFYING -> PROTOTYPE_REVIEW or PLAN_REVIEW
    if (action === 'advance_prototype') {
      store.updateJob(job.id, (j) => {
        j.status = 'PROTOTYPE_REVIEW';
        j.prototypeHtml = buildStandalonePrototypeHtml(text || j.messages[0]?.text);
        j.messages.push({ id: crypto.randomUUID(), sender: 'user', text: text || '프로토타입 시안 보기', at: now });
        j.messages.push({
          id: crypto.randomUUID(),
          sender: 'ai',
          text: '오른쪽 샌드박스 화면에 클릭 가능한 프로토타입을 띄웠어요! PC/모바일을 확인해 보신 뒤 승인하거나 수정 요청을 보내주세요.',
          at: now
        });
      });
      await telegram.send('EDITOR_DM', {
        jobId: job.id,
        title: '프로토타입 시안이 준비되었습니다',
        body: '스튜디오에서 시안을 확인하고 승인해 주세요.'
      });
      return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role) });
    }

    if (action === 'advance_plan') {
      const ai = await client.generateStepResponse({ job: { ...job, status: 'PLAN_REVIEW' }, userMessage: text || job.messages[0]?.text });
      store.updateJob(job.id, (j) => {
        j.status = 'PLAN_REVIEW';
        j.modificationPlan = ai.modificationPlan;
        j.technicalSpec = ai.technicalSpec;
        j.messages.push({ id: crypto.randomUUID(), sender: 'user', text: text || '수정 계획서 확인하기', at: now });
        j.messages.push({ id: crypto.randomUUID(), sender: 'ai', text: ai.replyText, at: now });
      });
      return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role) });
    }

    if (action === 'approve_plan') {
      store.updateJob(job.id, (j) => {
        j.status = 'PREVIEW_READY';
        j.messages.push({ id: crypto.randomUUID(), sender: 'user', text: '수정 계획서 승인', at: now });
        j.messages.push({
          id: crypto.randomUUID(),
          sender: 'ai',
          text: '구현과 자동화 테스트를 모두 통과해 격리 프리뷰를 띄웠어요! 오른쪽 프리뷰를 확인한 뒤 최종 승인해 주세요.',
          at: now
        });
      });
      await telegram.send('EDITOR_DM', {
        jobId: job.id,
        title: '프리뷰가 준비되었습니다 (승인 대기)',
        body: 'PC와 모바일 화면을 확인하신 뒤 운영 배포를 승인해 주세요.'
      });
      return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role) });
    }

    // Regular revision/feedback turn counting (independent 5-turn cap for clarify & prototype)
    let escalated = false;
    store.updateJob(job.id, (j) => {
      if (Array.isArray(tags)) j.tags = tags;
      j.messages.push({ id: crypto.randomUUID(), sender: 'user', text, at: now });

      if (j.pathType === 'PATH_2_FEATURE' && j.status === 'CLARIFYING') {
        j.clarifyTurns += 1;
        if (j.clarifyTurns >= MAX_LOOP_TURNS) {
          escalated = true;
          j.status = 'ESCALATED';
          j.escalationReason = '구체화 피드백 5회 초과로 개발자에게 자동 전달되었습니다.';
        }
      } else if (j.pathType === 'PATH_2_FEATURE' && j.status === 'PROTOTYPE_REVIEW') {
        j.prototypeTurns += 1;
        if (j.prototypeTurns >= MAX_LOOP_TURNS) {
          escalated = true;
          j.status = 'ESCALATED';
          j.escalationReason = '프로토타입 피드백 5회 초과로 개발자에게 자동 전달되었습니다.';
        } else {
          j.prototypeHtml = buildStandalonePrototypeHtml(text);
        }
      } else if (j.pathType === 'PATH_1_UI') {
        j.designFeedbackRounds += 1;
      }
    });

    if (escalated) {
      store.appendAudit({ event: 'AUTO_ESCALATED', jobId: job.id, actor: req.studioUser.username });
      await telegram.send('DEV_URGENT', {
        jobId: job.id,
        title: '편집자 5회 초과 자동 에스컬레이션',
        body: store.getJob(job.id).escalationReason
      });
      return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role), lock: lockStatus() });
    }

    const updated = store.getJob(job.id);
    const ai = await client.generateStepResponse({ job: updated, userMessage: text });
    store.updateJob(job.id, (j) => {
      const softHint =
        j.pathType === 'PATH_1_UI' && j.designFeedbackRounds > 5
          ? ' (팁: 미세 조정이 길어지면 언제든 우측 상단 [개발자 문의]로 넘겨주실 수 있어요.)'
          : '';
      j.messages.push({ id: crypto.randomUUID(), sender: 'ai', text: ai.replyText + softHint, chips: ai.chips || null, at: new Date().toISOString() });
    });

    return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role), lock: lockStatus() });
  });

  function finishLocalApproval(job, publishResult, req, res) {
    store.updateJob(job.id, j => {
      j.status = 'LOCAL_APPROVED';
      j.publishResult = publishResult;
      if (j.guardrail.destructive) j.devApprovedBy = req.studioUser.username;
    });
    store.appendAudit({ event: 'LOCAL_APPROVED', jobId: job.id, actor: req.studioUser.username });
    return res.json({ job: sanitizeJobForRole(job, req.studioUser.role), lock: lockStatus() });
  }

  // Legacy local preview approval. Publishing is disabled.
  app.post('/api/studio/jobs/:id/approve-preview', requireAuth, async (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'NOT_FOUND' });

    if (job.status !== 'PREVIEW_READY') return res.status(409).json({ error: 'PREVIEW_NOT_READY' });
    if (client.provider === 'codex' && (!job.changedFiles?.length || job.aiProvider !== 'codex')) {
      return res.status(409).json({ error: 'NO_CHANGES', message: '빌드가 완료된 화면 수정이 없습니다.' });
    }

    // Allow optional simulation override for destructive guardrail testing
    const guardrail = evaluateDestructiveGuardrail({
      changedFiles: req.body?.changedFiles || (job.guardrail?.reasons?.length ? [] : []),
      dbAction: req.body?.dbAction || null,
      affectedRecordCount: req.body?.affectedRecordCount || 0,
      aiRiskFlag: Boolean(req.body?.aiRiskFlag) || Boolean(job.guardrail?.destructive)
    });

    if (guardrail.destructive) {
      store.updateJob(job.id, (j) => {
        j.guardrail = guardrail;
        j.status = 'WAITING_DEV_APPROVAL';
      });
      store.appendAudit({
        event: 'WAITING_DEV_APPROVAL',
        jobId: job.id,
        actor: req.studioUser.username,
        reasons: guardrail.reasons
      });
      await telegram.send('DEV_URGENT', {
        jobId: job.id,
        title: '파괴적 작업 개발자 승인 요청',
        body: guardrail.reasons.map((r) => `${r.rule}: ${r.detail}`).join(', ')
      });
      return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role), lock: lockStatus() });
    }

    const publishResult = await worker.publishApprovedJob({
      jobId: job.id,
      summary: job.messages?.[0]?.text?.slice(0, 60) || '자동 수정 반영',
      changedFiles: job.changedFiles || []
    });
    return finishLocalApproval(job, publishResult, req, res);
  });

  // Developer destructive approval (executed in Studio Web UI after reviewing diff)
  app.post('/api/studio/jobs/:id/dev-approve', requireDeveloper, async (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'NOT_FOUND' });
    if (job.status !== 'WAITING_DEV_APPROVAL') return res.status(409).json({ error: 'APPROVAL_NOT_READY' });
    const publishResult = await worker.publishApprovedJob({
      jobId: job.id,
      summary: job.messages?.[0]?.text?.slice(0, 60) || '개발자 승인 반영',
      changedFiles: job.changedFiles || []
    });
    return finishLocalApproval(job, publishResult, req, res);
  });

  app.post('/api/studio/jobs/:id/rollback', requireAuth, (_req, res) => {
    res.status(409).json({error:'ROLLBACK_UNAVAILABLE',message:'운영 복구는 연결되지 않았습니다.'});
  });

  app.post('/api/studio/jobs/:id/escalate', requireAuth, async (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'NOT_FOUND' });
    store.updateJob(job.id, (j) => {
      j.status = 'ESCALATED';
      j.escalationReason = req.body?.reason || '편집자 수동 개발자 문의';
    });
    store.appendAudit({ event: 'MANUAL_ESCALATED', jobId: job.id, actor: req.studioUser.username });
    await telegram.send('DEV_URGENT', {
      jobId: job.id,
      title: '편집자 수동 문의 (ESCALATED)',
      body: store.getJob(job.id).escalationReason
    });
    return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role), lock: lockStatus() });
  });

  app.post('/api/studio/jobs/:id/cancel', requireAuth, (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'NOT_FOUND' });
    store.updateJob(job.id, (j) => {
      j.status = 'CANCELLED';
    });
    store.appendAudit({ event: 'JOB_CANCELLED', jobId: job.id, actor: req.studioUser.username });
    return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role), lock: lockStatus() });
  });

  // Developer-only audit log viewer
  app.get('/api/studio/audit-logs', requireDeveloper, (_req, res) => {
    return res.json({ logs: store.listAuditLogs(100) });
  });

  if (access) app.use(serveStudio(worker.repoRoot, admin ? 'dist-admin' : 'dist'));

  app.use((err, _req, res, next) => {
    if (err.statusCode===409) return res.status(409).json({error:err.code,message:err.message,activeJobId:err.activeJobId});
    if (err instanceof StudioAIError) return aiFailure(res, err);
    if (access) return res.status([400,413,415].includes(err.status)?err.status:500).json({error:'REQUEST_FAILED'});
    return next(err);
  });

  return app;
}

function sanitizeJobForRole(job, role) {
  if (job.workflow) {
    const {session,pending,approvals,planApproval,...view}=job;
    return view;
  }
  if (role === 'DEVELOPER') return job;
  const { technicalSpec, glossaryCandidates, ...editorView } = job;
  return editorView;
}

if (import.meta.main) {
  const port = Number(process.env.STUDIO_PORT || 4170);
  const provider = loadProvider();
  const app = createStudioApp({ provider });
  const host = process.env.STUDIO_CONTAINER === 'true' && process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1';
  app.listen(port, host, () => {
    console.log(`[twiiiins-studio-server] listening on http://127.0.0.1:${port}`);
  });
}
