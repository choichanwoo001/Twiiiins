import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const TERMINAL_STATES = new Set([
  'DEPLOYED',
  'ROLLED_BACK',
  'CANCELLED',
  'EXPIRED',
  'ESCALATED'
]);

export const ACTIVE_EXECUTION_STATES = new Set([
  'IMPLEMENTING_AND_TESTING',
  'DEPLOYING'
]);

export const HUMAN_WAIT_STATES = new Set([
  'LOCKED_RECEIVED',
  'CLARIFYING',
  'PROTOTYPE_REVIEW',
  'PLAN_REVIEW',
  'PREVIEW_READY',
  'WAITING_DEV_APPROVAL'
]);

export const LOCK_INACTIVITY_MS = 24 * 60 * 60 * 1000;
export const MAX_LOOP_TURNS = 5;

export class StudioStore {
  constructor(dataDir = process.env.STUDIO_DATA_DIR || path.resolve(process.cwd(), 'data')) {
    this.dataDir = dataDir;
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.stateFile = path.join(this.dataDir, 'studio-state.json');
    this.auditFile = path.join(this.dataDir, 'audit-logs.jsonl');
    this.state = this._loadState();
    this.recoverInterruptedJobs();
  }

  _loadState() {
    if (!fs.existsSync(this.stateFile)) {
      return { activeCodeLock: null, jobs: {} };
    }
    try {
      return JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
    } catch {
      return { activeCodeLock: null, jobs: {} };
    }
  }

  _saveState() {
    const tmp = `${this.stateFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmp, this.stateFile);
  }

  appendAudit(entry) {
    const record = {
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      ...entry
    };
    fs.appendFileSync(this.auditFile, `${JSON.stringify(record)}\n`, 'utf8');
    return record;
  }

  listAuditLogs(limit = 50) {
    if (!fs.existsSync(this.auditFile)) return [];
    const lines = fs.readFileSync(this.auditFile, 'utf8').trim().split('\n').filter(Boolean);
    return lines.slice(-limit).reverse().map((l) => JSON.parse(l));
  }

  /**
   * Home-server restart recovery (#30):
   * - Human-wait states persist across restart.
   * - Active execution states (IMPLEMENTING_AND_TESTING / DEPLOYING) abort safely to ESCALATED + unlock.
   */
  recoverInterruptedJobs() {
    const aborted = [];
    for (const job of Object.values(this.state.jobs)) {
      if (ACTIVE_EXECUTION_STATES.has(job.status)) {
        job.status = 'ESCALATED';
        job.escalationReason = '홈서버 재시작으로 진행 중이던 자동 실행이 안전하게 중단되었습니다.';
        job.updatedAt = new Date().toISOString();
        if (this.state.activeCodeLock?.jobId === job.id) {
          this.state.activeCodeLock = null;
        }
        this.appendAudit({
          event: 'RESTART_SAFE_ABORT',
          jobId: job.id,
          actor: 'system',
          detail: job.escalationReason
        });
        aborted.push(job);
      }
    }
    if (aborted.length > 0) this._saveState();
    return aborted;
  }

  expireStaleLock(now = Date.now()) {
    const lock = this.state.activeCodeLock;
    if (!lock) return null;
    const job = this.state.jobs[lock.jobId];
    if (!job || TERMINAL_STATES.has(job.status)) {
      this.state.activeCodeLock = null;
      this._saveState();
      return null;
    }
    const lastActivity = Date.parse(job.updatedAt || lock.acquiredAt);
    if (now - lastActivity >= LOCK_INACTIVITY_MS) {
      job.status = 'EXPIRED';
      job.updatedAt = new Date(now).toISOString();
      this.state.activeCodeLock = null;
      this._saveState();
      this.appendAudit({
        event: 'LOCK_AUTO_EXPIRED',
        jobId: job.id,
        actor: 'system',
        detail: '24시간 비활성으로 작업 잠금이 자동 해제되었습니다.'
      });
      return job;
    }
    return null;
  }

  getLockStatus(now = Date.now()) {
    this.expireStaleLock(now);
    const lock = this.state.activeCodeLock;
    if (!lock) return { locked: false, lock: null, job: null };
    return { locked: true, lock, job: this.state.jobs[lock.jobId] || null };
  }

  createJob({ actor, prompt, pathType, tags = [], targetPage = '/concerts' }) {
    this.expireStaleLock();
    const needsCodeLock = pathType !== 'PATH_0_CONTENT';
    if (needsCodeLock && this.state.activeCodeLock) {
      const err = new Error('이미 진행 중인 코드 수정 작업이 있습니다. 기존 작업을 완료하거나 취소한 뒤 새 작업을 시작해 주세요.');
      err.statusCode = 409;
      err.code = 'EDIT_LOCK_ACTIVE';
      err.activeJobId = this.state.activeCodeLock.jobId;
      throw err;
    }

    const now = new Date().toISOString();
    const id = `job-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const initialStatus = pathType === 'PATH_2_FEATURE' ? 'CLARIFYING' : 'LOCKED_RECEIVED';
    const job = {
      id,
      owner: actor.username,
      ownerDisplayName: actor.displayName,
      pathType,
      status: initialStatus,
      targetPage,
      tags: tags.slice(0, 5),
      clarifyTurns: 0,
      prototypeTurns: 0,
      designFeedbackRounds: 0,
      messages: [
        { id: crypto.randomUUID(), sender: 'user', text: prompt, tags: tags.slice(0, 5), at: now }
      ],
      prototypeHtml: null,
      modificationPlan: null,
      technicalSpec: null,
      glossaryCandidates: [],
      guardrail: { destructive: false, reasons: [] },
      createdAt: now,
      updatedAt: now
    };

    this.state.jobs[id] = job;
    if (needsCodeLock) {
      this.state.activeCodeLock = { jobId: id, owner: actor.username, acquiredAt: now };
    }
    this._saveState();
    this.appendAudit({
      event: 'JOB_CREATED',
      jobId: id,
      actor: actor.username,
      pathType,
      prompt
    });
    return job;
  }

  getJob(id) {
    return this.state.jobs[id] || null;
  }

  listJobs() {
    return Object.values(this.state.jobs).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  updateJob(id, mutator) {
    const job = this.state.jobs[id];
    if (!job) return null;
    mutator(job);
    job.updatedAt = new Date().toISOString();
    if (TERMINAL_STATES.has(job.status) && this.state.activeCodeLock?.jobId === id) {
      this.state.activeCodeLock = null;
    }
    this._saveState();
    return job;
  }

  forceUnlock(actor, reason = '개발자 강제 잠금 해제') {
    const lock = this.state.activeCodeLock;
    if (!lock) return null;
    const job = this.state.jobs[lock.jobId];
    if (job && !TERMINAL_STATES.has(job.status)) {
      job.status = 'CANCELLED';
      job.updatedAt = new Date().toISOString();
    }
    this.state.activeCodeLock = null;
    this._saveState();
    this.appendAudit({
      event: 'LOCK_FORCE_UNLOCKED',
      jobId: lock.jobId,
      actor: actor.username,
      detail: reason
    });
    return job || { id: lock.jobId };
  }
}
