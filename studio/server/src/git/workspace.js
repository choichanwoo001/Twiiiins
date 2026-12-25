import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { StudioAIError } from '../codex.js';

function block(message) { throw new StudioAIError(409, message); }
export const digest = data => createHash('sha256').update(data).digest('hex');
const dirty = () => block('저장소에 다른 변경이 있습니다. 파일을 보존하기 위해 중단했습니다. 개발자 확인이 필요합니다.');

export class Workspace {
  constructor(root) { this.root = fs.realpathSync(root); }

  git(...args) {
    try {
      return execFileSync('git', ['-c', 'core.hooksPath=' + path.join(this.root,'.git','studio-disabled-hooks'),
        '-c', 'commit.gpgSign=false', '-c', 'user.name=Twiiiins Studio', '-c', 'user.email=studio@localhost',
        ...args], { cwd: this.root, windowsHide: true, encoding: 'utf8', timeout: 30000,
        stdio: ['ignore','pipe','pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    } catch { block('Git 저장소 상태와 브랜치 동기화를 확인해 주세요.'); }
  }

  head() {
    if (!fs.existsSync(path.join(this.root, '.git')) || this.git('branch','--show-current').trim() !== 'aistudio')
      block('전용 aistudio 브랜치에서만 수정할 수 있습니다. 로컬 체험 서버를 사용해 주세요.');
    return this.git('rev-parse','HEAD').trim();
  }

  clean(expected) {
    const head = this.head();
    if ((expected && expected !== head) || this.git('status','--porcelain','--untracked-files=normal')) dirty();
    return head;
  }

  main() {
    if (this.git('remote').split(/\s/).includes('origin')) {
      this.git('fetch','--no-tags','origin','refs/heads/main:refs/remotes/origin/main');
      return this.git('rev-parse', 'refs/remotes/origin/main').trim();
    }
    return this.git('rev-parse','refs/heads/main').trim();
  }

  start(lastApproved,merged) {
    const head = this.clean();
    const main = this.main();
    const base = this.git('merge-base', main, head).trim();
    if (merged && head===lastApproved && base!==main &&
        this.git('merge-base',merged,main).trim()===merged && !this.filesBetween(head,merged).length) {
      // Both histories describe the same approved tree. Record the join without replaying edits.
      const join=this.git('commit-tree',merged+'^{tree}','-p',head,'-p',merged,'-m','chore: 승인된 운영 버전 동기화').trim();
      this.git('merge','--ff-only',join);
      if (merged!==main) this.git('merge','--no-edit','-m','chore: 운영 변경 동기화',main);
      return {main,sha:this.clean(),synchronized:true};
    }
    if (base === head && main !== head) {
      this.git('merge','--ff-only',main);
    } else if (base !== main && !this.git('diff','--name-only',base,head)) {
      // A cancelled task leaves history, but no content delta. Preserve both histories.
      this.git('merge','--no-edit','-m','chore: 운영 변경 동기화',main);
    } else if (base !== main) {
      block('운영 버전과 미반영 작업이 동시에 변경됐습니다. 개발자가 병합한 후 다시 시도해 주세요.');
    } else if (head !== main && lastApproved !== head && this.git('diff','--name-only',main,head)) {
      block('확인되지 않은 이전 작업이 남아 있습니다. 먼저 변경 이력을 검토해 주세요.');
    }
    const sha = this.clean();
    return { main, sha, synchronized:sha!==head };
  }

  read(file) {
    const target = path.resolve(this.root,file);
    if (!target.startsWith(this.root + path.sep) || fs.realpathSync(target) !== target ||
        fs.statSync(target).nlink !== 1) dirty();
    return fs.readFileSync(target,'utf8');
  }

  filesBetween(a,b) {
    return this.git('diff','--no-renames','--name-only','-z',a,b).split('\0').filter(Boolean);
  }

  restoreMap(from, to, allowed) {
    const result = new Map();
    for (const file of this.filesBetween(from,to)) {
      if (!allowed.includes(file)) dirty();
      const current = this.read(file);
      const value = this.git('show',to + ':' + file);
      result.set(file, current.includes('\r\n') ? value.replace(/\r?\n/g,'\r\n') : value);
    }
    return result;
  }

  // Persist before/after hashes before writing. Only unchanged Studio-owned edits are recoverable.
  prepare(sha, files) {
    this.clean(sha);
    const entries = [];
    for (const [file, value] of files) {
      this.git('ls-files','--error-unmatch','--',file);
      const original = this.read(file);
      if (original !== value) entries.push({ file, before: digest(original), after: digest(value) });
    }
    if (!entries.length) throw new StudioAIError(422, '실제 변경 내용이 없습니다.');
    return { sha, entries };
  }

  apply(pending, files) {
    this.clean(pending.sha);
    for (const {file,before} of pending.entries) {
      if (digest(this.read(file)) !== before) dirty();
      fs.writeFileSync(path.join(this.root,file), files.get(file));
    }
  }

  // Only adopt a commit made by this job, with exactly the files validated before the crash.
  committed(pending) {
    const sha = this.clean();
    if (!pending.ready || this.git('show','-s','--format=%P',sha).trim() !== pending.sha ||
        this.git('show','-s','--format=%s',sha).trim() !== pending.ready.label) dirty();
    const files = new Set(this.filesBetween(pending.sha,sha));
    if (files.size !== pending.entries.length) dirty();
    for (const {file,after} of pending.entries) {
      if (!files.has(file) || digest(this.read(file)) !== after) dirty();
    }
    return sha;
  }

  rollback(pending) {
    if (!pending) return;
    if (this.head() !== pending.sha || this.git('diff','--cached','--name-only')) dirty();
    const restore = [];
    for (const {file,before,after} of pending.entries) {
      const hash = digest(this.read(file));
      if (hash === after) restore.push(file);
      else if (hash !== before) dirty();
    }
    if (restore.length) this.git('restore','--source=' + pending.sha,'--worktree','--',...restore);
    this.clean(pending.sha);
  }

  commit(pending, label) {
    if (this.head() !== pending.sha || this.git('diff','--cached','--name-only') ||
        this.git('ls-files','--others','--exclude-standard')) dirty();
    const paths = pending.entries.map(e => e.file);
    if (this.git('diff','--name-only','-z').split('\0').some(f => f && !paths.includes(f))) dirty();
    for (const {file,after} of pending.entries) if (digest(this.read(file)) !== after) dirty();
    this.git('commit','--only','-m',label,'--',...paths);
    return this.clean();
  }
}

// Explicit provisioning command for a clean, dedicated server checkout.
if (import.meta.main) {
  const repo = new Workspace(process.cwd());
  if (repo.git('branch','--show-current').trim() !== 'main' || repo.git('status','--porcelain')) dirty();
  const main = repo.main();
  for (const name of ['develop','aistudio']) {
    if (!repo.git('branch','--list',name).trim()) {
      const remote = repo.git('branch','-r','--list','origin/' + name).trim();
      repo.git('branch',name,remote || main);
    }
  }
  repo.git('switch','aistudio');
  console.log(repo.start());
}
