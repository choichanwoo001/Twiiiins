import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateDestructiveGuardrail } from './guardrail.js';

const execFileAsync = promisify(execFile);

export const MAX_BUILD_RETRIES = 3;
const PATH_1_ALLOWED_RE = /^frontend\/src\/(?!views\/(?:Admin|Login)\.vue$|components\/admin\/).+/i;

/**
 * Validates that proposed file edits stay inside the Path 1 allowlist (public frontend/src/** only, #31).
 */
export function validatePath1Allowlist(filePaths = []) {
  const violations = [];
  for (const raw of filePaths) {
    const normalized = String(raw).replaceAll('\\', '/').replace(/^\.\//, '');
    if (normalized.includes('..') || !PATH_1_ALLOWED_RE.test(normalized)) {
      violations.push(normalized);
    }
  }
  return { ok: violations.length === 0, violations };
}

/**
 * Applies structured file patches safely inside repoRoot (rejecting path traversal).
 */
export function applyFilePatches(repoRoot, patches = []) {
  const applied = [];
  const rootResolved = path.resolve(repoRoot);
  for (const patch of patches) {
    const rel = String(patch.path || '').replaceAll('\\', '/').replace(/^\.\//, '');
    const target = path.resolve(rootResolved, rel);
    if (!target.startsWith(rootResolved + path.sep)) {
      throw new Error(`Unsafe patch path blocked: ${rel}`);
    }
    if (patch.mode === 'replace') {
      const current = fs.readFileSync(target, 'utf8');
      if (!current.includes(patch.find)) {
        throw new Error(`Patch target snippet not found in ${rel}`);
      }
      fs.writeFileSync(target, current.replace(patch.find, patch.replace), 'utf8');
    } else if (patch.mode === 'write') {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, patch.content, 'utf8');
    } else {
      throw new Error(`Unsupported patch mode: ${patch.mode}`);
    }
    applied.push(rel);
  }
  return applied;
}

// Validate every replacement against the exact source shown to the model before writing any file.
export function prepareSelectedPatches({ patches, fileMap }) {
  const pending = new Map();
  for (const patch of patches) {
    const { path: rel, mode, find, replace } = patch || {};
    if (mode !== 'replace' || !fileMap.has(rel) || !validatePath1Allowlist([rel]).ok ||
        typeof find !== 'string' || !find.trim() || typeof replace !== 'string') {
      throw new Error('Invalid selection or replacement');
    }
    const original = fileMap.get(rel);
    const current = pending.get(rel) ?? original;
    const newline = original.includes('\r\n') ? '\r\n' : '\n';
    const needle = find.replace(/\r?\n/g, newline);
    if (!current.includes(needle) || current.indexOf(needle) !== current.lastIndexOf(needle)) {
      throw new Error('Expected a unique match');
    }
    pending.set(rel, current.replace(needle, () => replace.replace(/\r?\n/g, newline)));
  }
  return pending;
}

export function applySelectedPatches(repoRoot, { patches, fileMap }) {
  const pending = prepareSelectedPatches({ patches, fileMap });
  const root = fs.realpathSync(repoRoot);
  const written = [];
  function rollback() {
    for (const rel of written) {
      const target = path.join(root, rel);
      if (fs.realpathSync(target) === target && fs.readFileSync(target, 'utf8') === pending.get(rel)) {
        fs.writeFileSync(target, fileMap.get(rel), 'utf8');
      }
    }
  }
  try {
    for (const [rel, result] of pending) {
      const target = path.join(root, rel);
      if (fs.realpathSync(target) !== target || fs.readFileSync(target, 'utf8') !== fileMap.get(rel)) {
        throw new Error('Source changed during generation');
      }
      if (result === fileMap.get(rel)) continue;
      fs.writeFileSync(target, result, 'utf8');
      written.push(rel);
    }
    if (!written.length) throw new Error('Empty changes');
    return { changedFiles: written, rollback };
  } catch (err) {
    rollback();
    throw err;
  }
}

export class StudioWorker {
  constructor({
    repoRoot = path.resolve(process.cwd(), '..', '..'),
    gitPushEnabled = process.env.STUDIO_GIT_PUSH_ENABLED === 'true',
    runCommand = defaultRunCommand
  } = {}) {
    this.repoRoot = repoRoot;
    this.gitPushEnabled = gitPushEnabled;
    this.runCommand = runCommand;
  }

  /**
   * Executes the 2-stage quality gate (#31) with up to 3 self-fix attempts.
   * Stage 1: allowlist + frontend build.
   * Stage 2: destructive guardrail evaluation on changed files.
   */
  async runQualityGate({ build, pathType, changedFiles = [], aiRiskFlag = false, aiRiskReason = '', selfFix = null, maxAttempts = MAX_BUILD_RETRIES }) {
    if (pathType === 'PATH_1_UI') {
      const allow = validatePath1Allowlist(changedFiles);
      if (!allow.ok) {
        return {
          ok: false,
          escalate: true,
          stage: 'ALLOWLIST',
          error: `허용되지 않은 경로 수정 차단: ${allow.violations.join(', ')}`
        };
      }
    }

    let attempts = 0;
    let lastError = '';
    while (attempts < maxAttempts) {
      attempts += 1;
      try {
        const activatePreview = build ? await build() : undefined;
        if (!build) await this.runCommand('npm', ['run', 'build'], { cwd: path.join(this.repoRoot, 'frontend') });
        const guardrail = evaluateDestructiveGuardrail({
          changedFiles,
          aiRiskFlag,
          aiRiskReason
        });
        return {
          ok: true,
          activatePreview,
          attempts,
          guardrail,
          changedFiles
        };
      } catch (err) {
        lastError = err.stderr || err.message || String(err);
        if (attempts < maxAttempts && typeof selfFix === 'function') {
          await selfFix({ attempt: attempts, error: lastError });
        }
      }
    }

    return {
      ok: false,
      escalate: true,
      attempts,
      stage: 'BUILD_TEST_RETRY_EXCEEDED',
      error: `자동 빌드/테스트 ${maxAttempts}회 실패: ${lastError.slice(0, 400)}`
    };
  }

  // Phase 9 will submit a reviewed PR. No setting can enable a direct push.
  async publishApprovedJob({ jobId, summary, changedFiles = [] }) {
    return { pushed: false, dryRun: true, jobId, summary, changedFiles };
  }
}

async function defaultRunCommand(cmd, args, opts = {}) {
  const options = { ...opts, windowsHide: true, maxBuffer: 10 * 1024 * 1024 };
  if (process.platform === 'win32' && cmd === 'npm' && args.join(' ') === 'run build') {
    return execFileAsync('cmd.exe', ['/d', '/c', 'npm run build'], options);
  }
  return execFileAsync(cmd, args, options);
}
