# Twiiiins 자동 수정 스튜디오 & 파이프라인 v2 기술 설계 스펙

> 현재 구현 범위와 배포 절차는 [Studio README](../studio/README.md)와 [관리자 설치 안내](../studio/INSTALL.md)를 따릅니다. 아래 기획안 중 DB 직접 수정과 미리보기 승인 직후 자동 배포는 적용하지 않습니다.

- **기준 맵:** [Map: Twiiiins 자동 수정 스튜디오 & 파이프라인 v2 설계](https://github.com/choichanwoo001/Twiiiins/issues/28)
- **기준 흐름:** [FigJam · 자동 수정 파이프라인 v2](https://www.figma.com/board/nQ8lkwbUgUi8z66YFYsoIc/Twiiiins-%C2%B7-%EB%8C%80%ED%99%94%EB%A1%9C-%EC%9B%B9%EC%82%AC%EC%9D%B4%ED%8A%B8-%EC%88%98%EC%A0%95%ED%95%98%EA%B8%B0?node-id=17-314)
- **표준 용어집:** [GLOSSARY.md](../GLOSSARY.md) (`## 자동 수정 스튜디오`)
- **관련 ADR:** [ADR-0006](adr/0006-isolate-site-editor-studio-app.md) · [ADR-0007](adr/0007-auto-deploy-on-editor-preview-approval.md) · [ADR-0008](adr/0008-split-homeserver-studio-and-oci-production.md)

---

## 1. 시스템 개요 및 아키텍처 경계

비개발자 **편집자**가 본 사이트(`twiiiins.com`)와 격리된 독립 웹 **스튜디오**(`studio.twiiiins.com`)에서 자연어 대화와 요소 태그만으로 웹사이트 콘텐츠·UI·신규 기능을 안전하게 수정·검수·배포할 수 있도록 설계한다.

```mermaid
flowchart LR
  Editor["편집자 / 개발자"] -->|"HTTPS · 세션 인증"| Tunnel["Cloudflare Tunnel (추후 자체 역프록시 전환 가능)"]
  Tunnel --> Studio["집 홈서버: 스튜디오 웹/백엔드 · AI 워커"]
  Studio -->|"GLOSSARY.md 자동 주입"| Claude["Claude API"]
  Studio -->|"경로 1·2 격리 빌드/검수"| Preview["홈서버 격리 프리뷰 (tests/compose.yml)"]
  Studio -->|"경로 0 단건 콘텐츠 수정 (서버 전용 토큰)"| ProdAPI["OCI 본 사이트 API"]
  Studio -->|"승인 완료 커밋 푸시"| GitHub["GitHub main"]
  GitHub -->|"원자적 배포 + 3분 자동 감시/롤백"| OCI["OCI 운영서버 (twiiiins.com)"]
  Studio -->|"알림 · 딥링크"| Telegram["Telegram Bot"]
```

### 핵심 전제 (코드베이스 조사 [#34](https://github.com/choichanwoo001/Twiiiins/issues/34))
- **프론트엔드:** Vue 3.4, Vite 5, Pinia 2, Vue Router 4, TipTap 3. 공통 컴포넌트는 `frontend/src/components/common/`, 공개 디자인 기준은 [docs/website-design.md](website-design.md).
- **백엔드 인증:** JWT가 아닌 DB 세션 기반 불투명 Bearer 토큰(`admin_sessions`, SHA-256, 8시간 만료, `AdminTokenFilter`).
- **격리 테스트 스택:** `dev-data` 모킹은 Vite 개발 서버 전용(`apply: 'serve'`)이나, `tests/compose.yml` + `scripts/test-stack.py`에 MySQL `tmpfs` + Mailpit + Translation Stub + Spring Boot + Nginx 격리 환경이 이미 구축되어 있어 홈서버 프리뷰에 재사용한다.
- **선행 보강 필요:** `@Version` 낙관적 락은 현재 `News`, `ContentTranslation`에만 존재하므로 `Concert` 등 경로 0 대상 엔티티로 확대 필요. `deploy.yml`의 비원자적 `rm -rf` 덮어쓰기 및 무롤백 구조 개선 필요.

---

## 2. 작업 잠금 · 태스크 분해 · 라우터 계약 ([#30](https://github.com/choichanwoo001/Twiiiins/issues/30))

### 2.1 작업 잠금 (Edit Lock)
- **코드 수정(경로 1·2):** 요청 접수(`LOCKED_RECEIVED`)부터 종료 상태(`DEPLOYED`, `ROLLED_BACK`, `CANCELLED`, `EXPIRED`, `ESCALATED`)까지 저장소 전역 단일 잠금을 유지한다.
- **대기열 없음 & UI 분리:** 잠금 중에는 신규 작업 시작을 차단하되, 현재 진행 중인 수정 작업 스레드 안에서의 피드백·승인·취소는 허용한다.
- **잠금 해제 조건:** 정상 종료, 편집자 수동 취소, 24시간 비활성 자동 만료(`EXPIRED`), 개발자 강제 해제.
- **DB 콘텐츠 수정(경로 0):** 코드 작업 잠금과 분리해 독립 실행하며, 모든 대상 엔티티에 `@Version` 낙관적 락을 적용한다(`409 Conflict` 발생 시 최신 값으로 재제안).

### 2.2 태스크 분해 및 3갈래 의도·난이도 라우터
- **태스크 분해:** 한 요청에 DB 콘텐츠 수정과 코드 수정이 섞이면 두 개의 독립 수정 작업으로 분해해 순차 실행한다(부분 성공 유지). UI 수정과 기능 추가가 섞인 코드 요청은 하나의 경로 2 작업으로 통합한다.
- **라우터 분기:**
  - **경로 0 (콘텐츠 즉시 수정):** 공연 일정·장소·뉴스레터 등 기존 CMS DB 레코드 수정.
  - **경로 1 (UI/UX 수정 · Editor 모드):** 공개 화면의 문구·여백·색상·레이아웃 등 프론트엔드 UI 변경.
  - **경로 2 (기능 추가·복합 요청):** 신규 화면·기능 추가, 백엔드/API 연동, 구조 변경. 의도가 애매하면 안전하게 **경로 2로 폴백**한다.

### 2.3 영속 상태 머신 및 홈서버 재시작 복구
- 모든 수정 작업 상태는 스튜디오 DB에 영속 저장한다.
- 홈서버 재시작 시 **사람 대기 상태**(`CLARIFYING`, `PLAN_REVIEW`, `PREVIEW_READY`, `WAITING_DEV_APPROVAL`)는 그대로 복원하고, **능동 실행 중 중단된 상태**(`IMPLEMENTING_AND_TESTING`, `DEPLOYING`)는 안전하게 `ESCALATED`로 전환·작업 잠금 해제 후 개발자에게 즉시 알림을 보낸다.

---

## 3. 경로 1: Editor 모드 & 코드 품질 게이트 ([#31](https://github.com/choichanwoo001/Twiiiins/issues/31), [#35](https://github.com/choichanwoo001/Twiiiins/issues/35))

### 3.1 요소 선택·태그 (Overlay Inspector)
- **메타데이터 주입:** 에디터/프리뷰 전용 Vite 플러그인이 DOM에 `data-studio-source`·`data-studio-component` 메타데이터를 주입한다(운영 프로덕션 빌드에서는 완전 제외). 스튜디오와 프리뷰 간 통신은 `iframe` `postMessage` 브릿지를 사용한다.
- **화면 비교:** 기본 탭인 ‘수정 화면’은 로컬 편집본을 보여준다. ‘실시간’을 누르면 수정 중인 페이지와 같은 경로를 운영 사이트(`https://twiiiins.com`)에서 불러온다. 운영 사이트 안에서 이동한 경로는 편집본에 반영하지 않는다. 로컬 샘플 데이터는 운영 데이터와 다를 수 있다.
- **대상 범위 & 뷰포트:** 공개 화면 전용(`/admin`, `/login` 제외). 수정 화면의 탐색 모드에서 사이트 메뉴로 이동하고 요소 선택 모드에서 수정할 부분을 고른다. 두 탭은 PC(`1366px`)와 모바일(`390px`) 설정을 공유한다. 요소 선택과 승인 버튼은 수정 화면에서만 제공한다.
- **다중 태그 & 입력:** 여러 요소를 선택하고 자연어로 수정을 요청한다. 선택한 요소가 있을 때만 입력창 위에 목록과 개수를 표시한다.
- **DB 연동 요소 처리 규칙 ([#35](https://github.com/choichanwoo001/Twiiiins/issues/35) 시안 검증 반영):**
  - 공연 카드 등 DB 연동 요소도 요소 선택 모드에서 **클릭을 막지 않고 정상 태그**한다(Vue 컴포넌트 소스 + DB 엔티티 참조를 함께 보관).
  - 채팅 지시 제출 시점에 의도를 판별해 **형식·디자인 수정**이면 경로 1(Vue 컴포넌트 코드 수정)을 유지하고, **실제 데이터 값 변경**(시간·날짜·장소 등)일 때만 경로 0(콘텐츠 즉시 수정)으로 개입·분기한다.
- **다국어(i18n):** UI 문구 수정 시 영어·독일어 등 모든 지원 언어 키 세트를 함께 갱신한다.

### 3.2 2단계 코드 품질 게이트
1. **정적·빌드 게이트:** 허용 경로 화이트리스트(`frontend/src/**` 공개 화면 전용), TypeScript/ESLint, `vite build`, Vitest 통과 확인.
2. **Claude 1-pass 리팩토링 패스:** [docs/website-design.md](website-design.md) 토큰 준수 여부 및 `frontend/src/components/common/` 공통 컴포넌트 재사용 여부를 1회 자동 점검·정리.
- **반복 한도:** AI 빌드·테스트 자가 수정은 **최대 3회**로 제한(초과 시 `ESCALATED`). 편집자의 디자인 피드백은 강제 차단하지 않되 **5회 초과 시 소프트 안내**(개발자 문의 제안)를 표시한다.

---

## 4. 경로 2: 구체화 루프 · 백그라운드 Glossary · 프로토타입 · 수정 계획서 ([#32](https://github.com/choichanwoo001/Twiiiins/issues/32))

### 4.1 5회 피드백 제한 및 에스컬레이션
- **구체화 루프**와 **프로토타입 루프** 각각 **독립 최대 5회**로 제한한다(수정·방향 변경 요청 턴만 카운트; 단순 확인·승인 제외).
- 구체화 매 턴마다 AI가 **기본안 1개 + 핵심 질문 최대 3개(클릭형 선택지 칩 + 자유 입력)**를 제시한다.
- 5회 미만이어도 상시 제공되는 **`개발자 문의` 버튼**으로 조기 에스컬레이션할 수 있으며, 5회 초과 또는 수동 문의 시 `ESCALATED` 전환 + **작업 잠금 즉시 해제** + 대화·계획서·프로토타입 HTML 스냅샷을 개발자에게 Telegram으로 전달한다.

### 4.2 백그라운드 `GLOSSARY.md` 자동 매핑
- 편집자 UI에는 용어집을 노출하지 않는다.
- 스튜디오 백엔드가 모든 Claude API 호출에 저장소 최신 [GLOSSARY.md](../GLOSSARY.md)를 **읽기 전용 시스템 컨텍스트**로 자동 주입한다.
- AI는 내부 계획·코드 작성 시 표준 용어를 준수하고 편집자에게는 쉬운 한국어로 안내하며, 신규 개념 등장 시 `GLOSSARY.md`를 임의 수정하지 않고 개발자용 요약에 **'신규 도메인 용어 후보'**로만 기록한다.

### 4.3 인터랙티브 프로토타입 & 비개발자 수정 계획서
- **프로토타입 분기:** 새 화면이나 눈에 보이는 UI·기능 추가 시에만 생성(순수 로직·설정 변경은 생략 후 수정 계획서로 직행).
- **렌더링 & 구현 연결:** [docs/website-design.md](website-design.md) 토큰과 더미 데이터를 반영한 **단일 자급자족 HTML(외부 네트워크 차단)**을 생성해 Split View의 샌드박스 `<iframe>`(`sandbox="allow-scripts"`, PC/모바일 토글)에 띄운다. 승인된 프로토타입 HTML은 구현 에이전트의 참조 입력으로만 넘기며, 실제 코드는 기존 Vue 공통 컴포넌트로 재구현한다.
- **수정 계획서 (편집자 4단 요약 카드):** 기술 용어(파일 경로, API, DB, CSS, PR 등)를 완전 배제하고 ① 무엇이 바뀌나요? ② 어느 화면에 적용되나요? ③ 기존 데이터·기능에 영향이 있나요? ④ 프로토타입 요약만 표시한다(기술 명세는 개발자 전용 보관).

---

## 5. 인증 · 파괴적 작업 가드레일 · Telegram 알림 · 감사 로그 ([#33](https://github.com/choichanwoo001/Twiiiins/issues/33))

### 5.1 독립 인증 및 역할 분리
- `studio.twiiiins.com`은 본 사이트 `admin_sessions`에 직접 결합하지 않고 **스튜디오 독립 인증**(화이트리스트 계정 + HttpOnly 세션 쿠키)을 사용한다.
- **`DEVELOPER` (전체 권한):** 모든 기능 + 파괴적 작업 승인/반려, 작업 잠금 강제 해제, 기술 명세·감사 로그 열람, 수동 롤백.
- **`EDITOR` (안전한 하위 권한):** 대화, 요소 태그, 프로토타입·프리뷰 승인, 본인 작업 취소, 개발자 문의.
- 경로 0 본 사이트 API 호출은 스튜디오 백엔드 내부 전용 시크릿 토큰으로만 수행한다(브라우저 노출 금지).

### 5.2 파괴적 작업 이중 방어 ([ADR-0007](adr/0007-auto-deploy-on-editor-preview-approval.md))
아래 둘 중 하나라도 해당하면(OR 조건) 프리뷰까지는 생성하되 편집자 승인 직후 `WAITING_DEV_APPROVAL`로 자동 배포를 차단한다:
1. **정적 규칙 (100% 결정론적 차단):** DB 스키마·마이그레이션(`db/migration/**`, `@Entity`/`@Table`), 인증·보안 설정(`SecurityConfig`, `AdminTokenFilter` 등), 배포·인프라(`.github/**`, `Dockerfile*`, `compose*.yml`, `nginx/**`, `.env*`), 의존성(`package.json`, `build.gradle*`), 경로 0 삭제(`DELETE`)·다건 일괄 수정(2건 이상)·뉴스레터 실제 발송 트리거.
2. **AI 보조 위험 플래그 (`ai_risk_flag`):** 정적 규칙 외 고위험 변경(예: 공개 메인 섹션 전체 비우기 등)을 Claude가 감지한 경우.
- **승인 실행:** Telegram에는 위험 사유 요약 + 스튜디오 딥링크만 발송하고, 실제 `[승인 후 배포]` / `[반려]`는 **스튜디오 웹에서 diff 확인 후** 실행한다.

### 5.3 Telegram 알림 등급 & 감사 로그
- **편집자 DM (딥링크 포함):** 프로토타입 준비, 프리뷰 승인 대기, 운영 배포 완료, 자동 롤백·에스컬레이션 안내.
- **개발자 즉시 알림 (긴급·승인):** `WAITING_DEV_APPROVAL`, 5회 초과/수동 `ESCALATED`, 빌드·테스트 3회 초과 실패, 운영 자동 롤백, 홈서버 재시작 중단.
- **개발자 정보성 알림 (1줄 요약):** 경로 2(신규 기능·화면 추가)의 비파괴적 정상 자동 배포 완료.
- **개발자 무알림 (로그만 기록):** 경로 0·1의 정상 자동 배포 완료.
- **감사 로그:** 스튜디오 DB의 append-only `audit_logs` 테이블에 요청 원문·경로·Before/After 스냅샷·승인 시각·배포 커밋 SHA·롤백 여부를 전수 기록한다.

---

## 6. 홈서버 프리뷰 · OCI 원자적 배포 · 자동 롤백 ([#29](https://github.com/choichanwoo001/Twiiiins/issues/29))

- **서버 경계 ([ADR-0008](adr/0008-split-homeserver-studio-and-oci-production.md)):** 본 사이트(`twiiiins.com`)는 OCI 운영서버 유지, 스튜디오·AI 워커·프리뷰만 집 홈서버 실행. 승인 커밋만 GitHub `main` 푸시 → OCI 단방향 배포.
- **외부 노출 (단계적 전환):** 초기는 **Cloudflare Tunnel(`cloudflared`)**로 포트포워딩 없이 자동 HTTPS 노출하되, 스튜디오 앱 인증·라우팅은 Cloudflare 전용 기능에 종속시키지 않아 추후 **자체 역프록시(Nginx/Caddy + DDNS/포트포워딩)**로 전환 가능하게 설계한다. 프리뷰 경로도 스튜디오 세션 인증을 필수화한다.
- **홈서버 2단계 프리뷰:**
  - 경로 1: 변경된 프론트엔드만 빠르게 빌드(`vite build`)해 정적 Nginx 프리뷰 + 고정 시드 백엔드 연결.
  - 경로 2: `tests/compose.yml` 기반 일회용 격리 풀스택(호스트 아키텍처 네이티브 빌드) 기동 및 E2E 실행.
  - 작업 종료 시 프리뷰 컨테이너·임시 리소스 즉시 정리.
- **OCI 원자적 배포 & 자동 롤백:**
  - 프론트엔드: `releases/<sha>` 업로드 후 심볼릭 링크 원자적 교체(최근 3개 보관).
  - 백엔드: 직전 정상 Docker 이미지 태그(`prev`) 보존(`linux/arm64` 유지).
  - 배포 직후 **3분간 자동 감시:** 핵심 엔드포인트(`/`, `/api/news`, `/api/concerts`, 헬스체크) **3회 연속 실패(5xx/타임아웃)** 또는 3분 내 **Nginx 5xx 5건 이상** 발생 시 즉시 직전 버전으로 자동 롤백 + Telegram 알림.

---

## 7. 구현 착수 전 선행 작업 및 후속 검토 항목

### 구현 Phase 0 선행 정비 (본 사이트 저장소)
1. `Concert` 등 경로 0 대상 엔티티에 `@Version` 낙관적 락 및 관리자 API 버전 전달 추가.
2. `.github/workflows/deploy.yml`을 `releases/<sha>` 심볼릭 링크 원자적 교체 + `prev` 이미지 보존 + 3분 헬스체크·자동 롤백 구조로 개선.

### 후속 상세화 항목 (구현 단계에서 확정)
- Claude API 단계별 모델 라우팅(Sonnet/Haiku/Opus 배분)·프롬프트 캐싱·월 토큰 예산 상한선
- Playwright E2E 및 시각 회귀 테스트 상세 케이스
- DB 콘텐츠 수정 + 코드 수정 통합 Undo(되돌리기) UX
- FigJam 보드(`17:314`)의 `3회 초과` 문구를 `5회 초과`로 동기화
