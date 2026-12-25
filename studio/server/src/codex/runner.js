import { hookArgs } from './hooks.js';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { StudioAIError } from '../codex.js';
// Launch a separate, read-only turn. Pass the prompt on stdin, never in the command line.
const schema = fileURLToPath(new URL('../edit-schema.json', import.meta.url));
const allowedEnv = /^(path|pathext|home|userprofile|username|systemroot|windir|comspec|appdata|localappdata|programdata|programfiles|temp|tmp|tmpdir|lang|lc_all|codex_home|https?_proxy|no_proxy|ssl_cert_file)$/i;

function cliError(err, diagnostics) {
  if (err.code === 'ENOENT' || err.code === 'EACCES') {
    return new StudioAIError(503, 'Codex CLI를 실행할 수 없습니다. 설치 경로와 실행 권한을 확인해 주세요.');
  }
  if (/no rollout found|session not found/i.test(diagnostics)) return new StudioAIError(409, '세션을 찾지 못했습니다. 새 계획으로 다시 시작해 주세요.');
  if (err.killed) return new StudioAIError(504, 'Codex 응답 시간이 초과되었습니다. 요청 범위를 줄여 다시 시도해 주세요.');
  if (/usage limit|rate limit|quota exceeded|too many requests|429\b/i.test(diagnostics)) {
    return new StudioAIError(429, 'Codex 사용 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.');
  }
  if (/unauthorized|not logged in|sign in|log in|codex login|authentication|401\b/i.test(diagnostics)) {
    return new StudioAIError(503, 'Studio를 실행한 PC에서 codex login으로 ChatGPT에 로그인해 주세요.');
  }
  return new StudioAIError(502, 'Codex 실행에 실패했습니다. CLI 버전, 로그인 상태와 네트워크를 확인해 주세요.');
}

export async function runCodex(messages, { edit = false, execute = execFile, persistent = false, session, onEvent, signal, outputSchema } = {}) {
  const input = [
    'Answer the final user message using the conversation below. Follow the system message.',
    'Do not use tools, inspect the computer or change files. Return only the requested answer.',
    JSON.stringify(messages)
  ].join('\n');
  if (input.length > 180000) throw new StudioAIError(400, '요청이 너무 깁니다. 선택 영역을 줄여 주세요.');
  if (signal?.aborted) signal.throwIfAborted();
  if (session && !/^[a-f0-9-]{36}$/i.test(session)) throw new StudioAIError(409, '저장된 작업 세션을 확인해 주세요.');
  const args = [
    'exec', '--json', ...(persistent || session ? [] : ['--ephemeral']), '--ignore-user-config', '--skip-git-repo-check',
    '--sandbox', 'read-only', ...(session ? [] : ['--no-read-memories', '--no-subagents']), '--web-search', 'disabled',
    '--disable', 'shell_tool', '--disable', 'apps', '--disable', 'plugins', ...hookArgs(process.env),
    '--disable', 'browser_use', '-c', 'project_doc_max_bytes=0', '-c', 'forced_login_method="chatgpt"',
    '--effort', 'low', ...(session ? ['resume', session] : []),
    ...(edit || outputSchema ? ['--output-schema', outputSchema || schema] : []), '-'
  ];
  const options = {
    cwd: tmpdir(), signal, windowsHide: true, shell: false, timeout: 120000, maxBuffer: 2 * 1024 * 1024,
    env: Object.fromEntries(Object.entries(process.env).filter(([key]) => allowedEnv.test(key)))
  };
  return new Promise((resolve, reject) => {
    const child = execute(process.env.STUDIO_CODEX_BIN || 'codex', args, options, (err, stdout, stderr) => {
      if (err) return reject(cliError(err, stderr + '\n' + stdout));
      let answer;
      let completed = false;
      for (const line of stdout.split('\n')) {
        if (!line.trim()) continue;
        let event;
        try { event = JSON.parse(line); } catch { break; }
        if (session && event.type==='thread.started' && event.thread_id!==session)
          return reject(new StudioAIError(409,'이전 작업과 다른 세션입니다.'));
        if (event.type === 'turn.failed') return reject(cliError({}, line));
        if (event.type === 'turn.completed') completed = true;
        if (event.type === 'item.completed' && event.item?.type === 'agent_message' &&
            (!event.item.phase || event.item.phase === 'final_answer')) answer = event.item.text;
      }
      if (!completed || typeof answer !== 'string' || !answer.trim()) {
        return reject(new StudioAIError(502, 'Codex에서 완전한 답변을 받지 못했습니다. 다시 시도해 주세요.'));
      }
      resolve(answer.trim());
    });
    // A missing executable or an early exit also reports the failure through the callback.
    // Stream only lifecycle and numeric usage. Never forward CLI diagnostics or raw model events.
    if (onEvent && child.stdout) {
      let buffer = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', chunk => {
        const lines = (buffer + chunk).split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          let event;
          try { event = JSON.parse(line); } catch { continue; }
          if (event.type === 'thread.started' && !session && /^[a-f0-9-]{36}$/i.test(event.thread_id)) onEvent('session', event.thread_id);
          if (event.type === 'turn.started') onEvent('started');
          if (event.type === 'turn.completed') onEvent('usage', {
            input: Number(event.usage?.input_tokens || 0), output: Number(event.usage?.output_tokens || 0)
          });
        }
      });
    }
    child.stdin.on('error', () => {});
    child.stdin.end(input, 'utf8');
  });
}
