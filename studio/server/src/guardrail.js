/**
 * Deterministic destructive-change guardrail (#33) + 3-way intent router (#30, #31, #35).
 */

const STATIC_DESTRUCTIVE_PATTERNS = [
  { rule: 'DB_MIGRATION', re: /(^|\/)(db\/migration|scripts\/migrate-)/i },
  { rule: 'ENTITY_SCHEMA', re: /backend\/src\/main\/java\/.*\/entity\//i },
  { rule: 'SECURITY_AUTH', re: /(SecurityConfig|AdminTokenFilter|AdminSession|AuthController|AuthService)/i },
  { rule: 'DEPLOY_INFRA', re: /(^|\/)(\.github\/|Dockerfile|docker-compose|compose\.ya?ml|nginx\/|\.env)/i },
  { rule: 'DEPENDENCIES', re: /(^|\/)(package\.json|package-lock\.json|build\.gradle(\.kts)?|settings\.gradle)/i }
];

export function evaluateDestructiveGuardrail({
  changedFiles = [],
  dbAction = null, // 'CREATE' | 'UPDATE' | 'DELETE' | 'NEWSLETTER_SEND'
  affectedRecordCount = 0,
  aiRiskFlag = false,
  aiRiskReason = ''
} = {}) {
  const reasons = [];

  for (const file of changedFiles) {
    const normalized = String(file).replaceAll('\\', '/');
    for (const { rule, re } of STATIC_DESTRUCTIVE_PATTERNS) {
      if (re.test(normalized)) {
        reasons.push({ source: 'STATIC_RULE', rule, detail: normalized });
      }
    }
  }

  if (dbAction === 'DELETE') {
    reasons.push({ source: 'STATIC_RULE', rule: 'DB_DELETE', detail: '데이터 삭제 작업 포함' });
  }
  if (dbAction === 'NEWSLETTER_SEND') {
    reasons.push({ source: 'STATIC_RULE', rule: 'NEWSLETTER_SEND', detail: '뉴스레터 구독자 실제 발송 트리거 차단' });
  }
  if (affectedRecordCount >= 2) {
    reasons.push({ source: 'STATIC_RULE', rule: 'DB_BULK_UPDATE', detail: `다건 일괄 수정 (${affectedRecordCount}건)` });
  }

  if (aiRiskFlag) {
    reasons.push({
      source: 'AI_RISK_FLAG',
      rule: 'AI_HIGH_RISK',
      detail: aiRiskReason || 'AI가 고위험 변경으로 표시함'
    });
  }

  return {
    destructive: reasons.length > 0,
    reasons
  };
}

/**
 * Route an Editor's message + tagged elements into Path 0 (DB content), Path 1 (UI/UX), or Path 2 (Feature/Complex).
 * Honors #35 UX rule: DB-bound tags stay Path 1 when the user asks to change visual format/layout,
 * and route to Path 0 only when the user asks to change actual data content.
 */
export function classifyIntent({ text = '', tags = [] } = {}) {
  const input = String(text).trim();
  const hasDbTag = tags.some((t) => t.isDbBound);
  const hasUiFormatCue = /(크게|작게|여백|간격|색상|배경|테두리|폰트|글씨|글꼴|정렬|레이아웃|형식|디자인|강조|버튼|모바일|반응형|숨기|보이)/.test(input);
  const hasDataValueCue = /(오타|삭제|지워|일정\s*(변경|수정)|공연\s*(추가|등록)|\d{1,2}:\d{2}|\d{4}[.-]\d{1,2}[.-]\d{1,2}|(시간|날짜|장소|주소|제목|내용)[^\n]{0,12}(을|를)\s*[^\n]{1,20}(으로|로)\s*(바꿔|변경|수정))/.test(input);
  const hasFeatureCue = /(새\s*화면|새\s*페이지|신규\s*기능|기능\s*추가|배너.*추가|구독.*배너|알림\s*신청|필터|검색\s*기능|연동|API|DB|데이터베이스|로그인|결제)/.test(input);

  // Mixed DB content + code request -> decompose (#30)
  if (hasDbTag && hasDataValueCue && hasUiFormatCue) {
    return {
      path: 'DECOMPOSE',
      subPaths: ['PATH_0_CONTENT', 'PATH_1_UI'],
      reason: 'DB 콘텐츠 값 변경과 UI 형식 수정이 함께 포함되어 두 개의 순차 작업으로 분해합니다.'
    };
  }

  // DB-bound tag with data-content intent -> Path 0 (#35)
  if (hasDbTag && hasDataValueCue && !hasUiFormatCue) {
    return {
      path: 'PATH_0_CONTENT',
      subPaths: ['PATH_0_CONTENT'],
      reason: 'DB 연동 요소의 실제 데이터 내용 변경 요청으로 판단해 콘텐츠 즉시 수정(경로 0)으로 분기합니다.'
    };
  }

  // Feature / new screen / complex -> Path 2
  if (hasFeatureCue) {
    return {
      path: 'PATH_2_FEATURE',
      subPaths: ['PATH_2_FEATURE'],
      reason: '신규 화면·기능 추가 요청으로 판단해 구체화·프로토타입 경로(경로 2)로 진행합니다.'
    };
  }

  // Tagged UI elements or explicit UI/UX styling -> Path 1
  if (tags.length > 0 || hasUiFormatCue) {
    return {
      path: 'PATH_1_UI',
      subPaths: ['PATH_1_UI'],
      reason: hasDbTag
        ? 'DB 연동 카드의 디자인·형식 수정 요청으로 판단해 UI 코드 수정(경로 1)을 유지합니다.'
        : '공개 화면 UI/UX 수정 요청으로 판단해 Editor 모드(경로 1)로 진행합니다.'
    };
  }

  // Fallback to Path 2 when ambiguous (#30)
  return {
    path: 'PATH_2_FEATURE',
    subPaths: ['PATH_2_FEATURE'],
    reason: '요청 범위가 모호해 안전한 구체화 경로(경로 2)로 기본 분기합니다.'
  };
}
