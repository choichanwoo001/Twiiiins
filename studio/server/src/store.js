import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const TERMINAL_STATES = new Set([
  'DEPLOYED',
  'LOCAL_APPROVED',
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
    this.file = path.join(dataDir, 'studio.sqlite');
    this.state = this.transaction(db => {
      db.exec('CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS metadata(id INTEGER PRIMARY KEY, revision INTEGER, lock TEXT); CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY, body TEXT NOT NULL)');
      const meta = db.prepare('SELECT * FROM metadata WHERE id=1').get();
      this.revision = meta?.revision || 0;
      if (meta) return {
        activeCodeLock: JSON.parse(meta.lock),
        jobs: Object.fromEntries(db.prepare('SELECT * FROM jobs').all().map(row => [row.id, JSON.parse(row.body)]))
      };
      // Import once, atomically. A corrupt legacy store must never silently unlock a job.
      const read = (file, fallback) => fs.existsSync(path.join(dataDir,file)) ? fs.readFileSync(path.join(dataDir,file),'utf8') : fallback;
      const state = JSON.parse(read('studio-state.json', '{"activeCodeLock":null,"jobs":{}}'));
      db.prepare('INSERT INTO metadata VALUES(1,0,?)').run(JSON.stringify(state.activeCodeLock));
      for (const job of Object.values(state.jobs)) db.prepare('INSERT INTO jobs VALUES(?,?)').run(job.id, JSON.stringify(job));
      for (const line of read('audit-logs.jsonl','').split('\n').filter(Boolean))
        db.prepare('INSERT INTO audit(body) VALUES(?)').run(JSON.stringify(JSON.parse(line)));
      return state;
    });
    this.recoverInterruptedJobs();
  }

  transaction(action) {
    const db = new DatabaseSync(this.file);
    try {
      db.exec('PRAGMA busy_timeout=3000; BEGIN IMMEDIATE');
      const result = action(db);
      db.exec('COMMIT');
      return result;
    } finally { db.close(); }
  }

  _saveState(job) {
    this.transaction(db => {
      const updated = db.prepare('UPDATE metadata SET revision=revision+1, lock=? WHERE id=1 AND revision=?')
        .run(JSON.stringify(this.state.activeCodeLock), this.revision);
      if (!updated.changes) throw new Error('Studio storage changed. Restart this instance.');
      const save = db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?)');
      for (const entry of job ? [job] : Object.values(this.state.jobs)) save.run(entry.id, JSON.stringify(entry));
    });
    this.revision++;
  }

  appendAudit(entry) {
    const record = { id: crypto.randomUUID(), at: new Date().toISOString(), ...entry };
    this.transaction(db => db.prepare('INSERT INTO audit(body) VALUES(?)').run(JSON.stringify(record)));
    return record;
  }

  listAuditLogs(limit = 50) {
    return this.transaction(db => db.prepare('SELECT body FROM audit ORDER BY seq DESC LIMIT ?').all(limit).map(row => JSON.parse(row.body)));
  }

  recoverInterruptedJobs() {
    const aborted = [];
    for (const job of Object.values(this.state.jobs)) {
      if (job.workflow && ['PLANNING','IMPLEMENTING_AND_TESTING','RESTORING'].includes(job.status)) {
        job.status = 'PAUSED';
        job.problem = '서버가 재시작되었습니다. 저장된 버전과 파일을 확인한 뒤 이어갈 수 있습니다.';
        this.appendAudit({ event: 'RESTART_PAUSED', jobId: job.id });
        aborted.push(job);
      } else if (ACTIVE_EXECUTION_STATES.has(job.status)) {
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
    if (!job.workflow && now - lastActivity >= LOCK_INACTIVITY_MS) {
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
      tags: [...tags],
      clarifyTurns: 0,
      prototypeTurns: 0,
      designFeedbackRounds: 0,
      messages: [
        { id: crypto.randomUUID(), sender: 'user', text: prompt, tags: [...tags], at: now }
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
    return Object.hasOwn(this.state.jobs, id) ? this.state.jobs[id] : null;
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
    this._saveState(job);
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
