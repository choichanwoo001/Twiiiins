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
  async runQualityGate({ pathType, changedFiles = [], aiRiskFlag = false, aiRiskReason = '', selfFix = null }) {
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
    while (attempts < MAX_BUILD_RETRIES) {
      attempts += 1;
      try {
        await this.runCommand('npm', ['run', 'build'], { cwd: path.join(this.repoRoot, 'frontend') });
        const guardrail = evaluateDestructiveGuardrail({
          changedFiles,
          aiRiskFlag,
          aiRiskReason
        });
        return {
          ok: true,
          attempts,
          guardrail,
          changedFiles
        };
      } catch (err) {
        lastError = err.stderr || err.message || String(err);
        if (attempts < MAX_BUILD_RETRIES && typeof selfFix === 'function') {
          await selfFix({ attempt: attempts, error: lastError });
        }
      }
    }

    return {
      ok: false,
      escalate: true,
      attempts,
      stage: 'BUILD_TEST_RETRY_EXCEEDED',
      error: `자동 빌드/테스트 자가 수정 ${MAX_BUILD_RETRIES}회 초과: ${lastError.slice(0, 400)}`
    };
  }

  /**
   * Unidirectional deploy handoff to GitHub main (ADR-0008).
   * Safe dry-run unless STUDIO_GIT_PUSH_ENABLED=true.
   */
  async publishApprovedJob({ jobId, summary, changedFiles = [] }) {
    if (!this.gitPushEnabled) {
      return {
        pushed: false,
        dryRun: true,
        commitMessage: `studio(${jobId}): ${summary}`,
        changedFiles
      };
    }

    if (changedFiles.length > 0) {
      await this.runCommand('git', ['add', ...changedFiles], { cwd: this.repoRoot });
    }
    const commitMessage = `studio(${jobId}): ${summary}`;
    await this.runCommand('git', ['commit', '-m', commitMessage], { cwd: this.repoRoot });
    await this.runCommand('git', ['push', 'origin', 'HEAD:main'], { cwd: this.repoRoot });
    const { stdout: sha } = await this.runCommand('git', ['rev-parse', '--short', 'HEAD'], { cwd: this.repoRoot });

    return {
      pushed: true,
      dryRun: false,
      commitSha: sha.trim(),
      commitMessage,
      changedFiles
    };
  }
}

async function defaultRunCommand(cmd, args, opts = {}) {
  const isWin = process.platform === 'win32';
  const bin = isWin && cmd === 'npm' ? 'npm.cmd' : cmd;
  return execFileAsync(bin, args, { ...opts, maxBuffer: 10 * 1024 * 1024 });
}
