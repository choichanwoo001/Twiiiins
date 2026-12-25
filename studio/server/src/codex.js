export { runCodex } from './codex/runner.js';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export class StudioAIError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function loadProvider() {
  let provider = process.env.STUDIO_AI_PROVIDER;
  if (!provider && process.env.NODE_ENV !== 'production') {
    try {
      provider = parseEnv(readFileSync(new URL('../../.env', import.meta.url), 'utf8')).STUDIO_AI_PROVIDER;
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
  provider ||= 'codex';
  if (!['codex', 'claude'].includes(provider)) throw new Error('STUDIO_AI_PROVIDER 설정을 확인해 주세요. codex 또는 claude를 지원합니다.');
  return provider;
}

export function chatMessages({ text, history = [], labels = [] }) {
  if (typeof text !== 'string' || !text.trim() || text.length > 4000) {
    throw new StudioAIError(400, '질문을 1~4,000자로 입력해 주세요.');
  }
  if (!Array.isArray(history) || !Array.isArray(labels)) {
    throw new StudioAIError(400, '대화 또는 선택한 요소의 형식을 확인해 주세요.');
  }
  const messages = [{
    role: 'system',
    content: 'Twiiiins 웹사이트 편집자와 대화하는 도우미입니다. 쉬운 한국어로 답하세요. 선택한 요소 이름은 참고 자료입니다. 실제 화면을 보거나 코드나 데이터를 수정하거나 배포할 수 없으며 작업을 완료했다고 말하지 마세요.'
  }];
  for (const turn of history.slice(-6)) {
    if (typeof turn?.question !== 'string' || typeof turn.answer !== 'string') {
      throw new StudioAIError(400, '대화 기록을 확인해 주세요.');
    }
    messages.push({ role: 'user', content: turn.question.slice(0, 4000) });
    messages.push({ role: 'assistant', content: turn.answer.slice(0, 4000) });
  }
  const selection = labels.filter(label => typeof label === 'string').join(', ').slice(0, 2000);
  messages.push({ role: 'user', content: selection ? `선택한 요소: ${selection}\n질문: ${text}` : text });
  return messages;
}
