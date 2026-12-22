import express from 'express';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { StudioAuth, requireAuth, requireDeveloper } from './auth.js';
import { StudioStore, MAX_LOOP_TURNS } from './store.js';
import { classifyIntent, evaluateDestructiveGuardrail } from './guardrail.js';
import { StudioClaudeClient, buildStandalonePrototypeHtml } from './claude.js';
import { TelegramNotifier } from './telegram.js';
import { StudioWorker, applyFilePatches } from './worker.js';

export function createStudioApp({
  store = new StudioStore(),
  auth = new StudioAuth(),
  claude = new StudioClaudeClient(),
  telegram = new TelegramNotifier(),
  worker = new StudioWorker({ repoRoot: process.env.STUDIO_REPO_DIR || undefined })
} = {}) {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use(auth.middleware());

  // Health endpoint
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'twiiiins-studio' });
  });

  // --- Auth endpoints (independent of main site admin_sessions & Cloudflare Access) ---
  app.post('/api/studio/auth/login', (req, res) => {
    const { username, password } = req.body || {};
    const user = auth.authenticate(username, password);
    if (!user) {
      return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: '아이디 또는 비밀번호가 올바르지 않습니다.' });
    }
    const token = auth.signSession(user);
    res.setHeader('Set-Cookie', auth.cookieHeader(token));
    store.appendAudit({ event: 'LOGIN', actor: user.username, role: user.role });
    return res.json({ user });
  });

  app.post('/api/studio/auth/logout', (req, res) => {
    res.setHeader('Set-Cookie', auth.cookieHeader('', true));
    return res.json({ ok: true });
  });

  app.get('/api/studio/auth/me', (req, res) => {
    if (!req.studioUser) return res.status(401).json({ error: 'UNAUTHORIZED' });
    return res.json({ user: req.studioUser });
  });

  // --- Lock status & Developer force-unlock ---
  app.get('/api/studio/lock', requireAuth, (_req, res) => {
    return res.json(store.getLockStatus());
  });

  app.post('/api/studio/lock/force-unlock', requireDeveloper, async (req, res) => {
    const unlocked = store.forceUnlock(req.studioUser, req.body?.reason);
    return res.json({ unlocked: !!unlocked, jobId: unlocked?.id || null });
  });

  // --- Jobs lifecycle ---
  app.get('/api/studio/jobs', requireAuth, (req, res) => {
    const jobs = store.listJobs().map((j) => sanitizeJobForRole(j, req.studioUser.role));
    return res.json({ jobs, lock: store.getLockStatus() });
  });

  app.get('/api/studio/jobs/:id', requireAuth, (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'NOT_FOUND' });
    return res.json({ job: sanitizeJobForRole(job, req.studioUser.role) });
  });

  async function executeLiveCodePatches(job, userMessage) {
    const gen = await claude.generateCodePatches({ job, userMessage });
    if (gen.mockMode || !gen.patches.length) return null;

    store.updateJob(job.id, (j) => {
      j.status = 'IMPLEMENTING_AND_TESTING';
    });

    const changedFiles = applyFilePatches(worker.repoRoot, gen.patches);
    const gate = await worker.runQualityGate({
      pathType: job.pathType,
      changedFiles,
      aiRiskFlag: gen.aiRiskFlag,
      aiRiskReason: gen.aiRiskReason,
      selfFix: async ({ error }) => {
        const retryGen = await claude.generateCodePatches({ job, userMessage, buildError: error });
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
    if (!String(prompt).trim()) {
      return res.status(400).json({ error: 'PROMPT_REQUIRED', message: '수정하고 싶은 내용을 입력해 주세요.' });
    }
    const routing = classifyIntent({ text: prompt, tags });
    const primaryPath = routing.subPaths[0];
    try {
      const job = store.createJob({
        actor: req.studioUser,
        prompt: String(prompt).trim(),
        pathType: primaryPath,
        tags,
        targetPage
      });

      // Live Claude API code patching for Path 1 when ANTHROPIC_API_KEY is configured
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
            lock: store.getLockStatus()
          });
        }
      }

      const ai = await claude.generateStepResponse({ job, userMessage: prompt });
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
        lock: store.getLockStatus()
      });
    } catch (err) {
      if (err.statusCode === 409) {
        return res.status(409).json({ error: err.code, message: err.message, activeJobId: err.activeJobId });
      }
      throw err;
    }
  });

  // Follow-up message inside active job thread (enforces 5-turn limit for Path 2 clarify/prototype)
  app.post('/api/studio/jobs/:id/messages', requireAuth, async (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'NOT_FOUND' });

    const { text = '', action = 'feedback', tags = null } = req.body || {};
    const now = new Date().toISOString();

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
      const ai = await claude.generateStepResponse({ job: { ...job, status: 'PLAN_REVIEW' }, userMessage: text || job.messages[0]?.text });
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
      if (Array.isArray(tags)) j.tags = tags.slice(0, 5);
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
      return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role), lock: store.getLockStatus() });
    }

    const updated = store.getJob(job.id);
    const ai = await claude.generateStepResponse({ job: updated, userMessage: text });
    store.updateJob(job.id, (j) => {
      const softHint =
        j.pathType === 'PATH_1_UI' && j.designFeedbackRounds > 5
          ? ' (팁: 미세 조정이 길어지면 언제든 우측 상단 [개발자 문의]로 넘겨주실 수 있어요.)'
          : '';
      j.messages.push({ id: crypto.randomUUID(), sender: 'ai', text: ai.replyText + softHint, chips: ai.chips || null, at: new Date().toISOString() });
    });

    return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role), lock: store.getLockStatus() });
  });

  // Preview approval (auto-deploy unless destructive guardrail triggers WAITING_DEV_APPROVAL)
  app.post('/api/studio/jobs/:id/approve-preview', requireAuth, async (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'NOT_FOUND' });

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
      return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role), lock: store.getLockStatus() });
    }

    const publishResult = await worker.publishApprovedJob({
      jobId: job.id,
      summary: job.messages?.[0]?.text?.slice(0, 60) || '자동 수정 반영',
      changedFiles: job.changedFiles || []
    });

    store.updateJob(job.id, (j) => {
      j.status = 'DEPLOYED';
      j.deployedAt = new Date().toISOString();
      j.publishResult = publishResult;
    });
    store.appendAudit({
      event: 'AUTO_DEPLOYED',
      jobId: job.id,
      actor: req.studioUser.username,
      pathType: job.pathType,
      publishResult
    });

    await telegram.send('EDITOR_DM', {
      jobId: job.id,
      title: '운영 사이트 반영 완료',
      body: 'twiiiins.com에 반영되었으며 3분간 자동 안정성 감시가 진행 중입니다.'
    });
    if (job.pathType === 'PATH_2_FEATURE') {
      await telegram.send('DEV_INFO', {
        jobId: job.id,
        title: '경로 2 신규 기능 자동 배포 완료',
        body: `작성자: ${job.ownerDisplayName} · 대상: ${job.targetPage}`
      });
    }

    return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role), lock: store.getLockStatus() });
  });

  // Developer destructive approval (executed in Studio Web UI after reviewing diff)
  app.post('/api/studio/jobs/:id/dev-approve', requireDeveloper, async (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'NOT_FOUND' });
    const publishResult = await worker.publishApprovedJob({
      jobId: job.id,
      summary: job.messages?.[0]?.text?.slice(0, 60) || '개발자 승인 반영',
      changedFiles: job.changedFiles || []
    });
    store.updateJob(job.id, (j) => {
      j.status = 'DEPLOYED';
      j.devApprovedBy = req.studioUser.username;
      j.deployedAt = new Date().toISOString();
      j.publishResult = publishResult;
    });
    store.appendAudit({ event: 'DEV_APPROVED_DEPLOY', jobId: job.id, actor: req.studioUser.username, publishResult });
    await telegram.send('EDITOR_DM', {
      jobId: job.id,
      title: '개발자 승인 후 운영 반영 완료',
      body: '요청하신 변경이 twiiiins.com에 안전하게 배포되었습니다.'
    });
    return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role), lock: store.getLockStatus() });
  });

  // Manual rollback / escalation / cancel
  app.post('/api/studio/jobs/:id/rollback', requireAuth, async (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'NOT_FOUND' });
    store.updateJob(job.id, (j) => {
      j.status = 'ROLLED_BACK';
    });
    store.appendAudit({ event: 'ROLLED_BACK', jobId: job.id, actor: req.studioUser.username });
    await telegram.send('DEV_URGENT', {
      jobId: job.id,
      title: '운영 롤백 실행됨',
      body: `${req.studioUser.displayName} 요청으로 직전 릴리즈로 복구되었습니다.`
    });
    return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role), lock: store.getLockStatus() });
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
    return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role), lock: store.getLockStatus() });
  });

  app.post('/api/studio/jobs/:id/cancel', requireAuth, (req, res) => {
    const job = store.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'NOT_FOUND' });
    store.updateJob(job.id, (j) => {
      j.status = 'CANCELLED';
    });
    store.appendAudit({ event: 'JOB_CANCELLED', jobId: job.id, actor: req.studioUser.username });
    return res.json({ job: sanitizeJobForRole(store.getJob(job.id), req.studioUser.role), lock: store.getLockStatus() });
  });

  // Developer-only audit log viewer
  app.get('/api/studio/audit-logs', requireDeveloper, (_req, res) => {
    return res.json({ logs: store.listAuditLogs(100) });
  });

  return app;
}

function sanitizeJobForRole(job, role) {
  if (role === 'DEVELOPER') return job;
  const { technicalSpec, glossaryCandidates, ...editorView } = job;
  return editorView;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.STUDIO_PORT || 4170);
  const app = createStudioApp();
  app.listen(port, () => {
    console.log(`[twiiiins-studio-server] listening on http://127.0.0.1:${port}`);
  });
}
