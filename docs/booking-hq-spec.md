# TWIIIINS Booking HQ 통합 구현 명세 (Spec)

> **목적**: 비공개 팀 전용 부킹·투어·공연 관리 시스템(Booking HQ)을 기존 `Twiiiins` 공식 웹사이트(Vue 3 + Spring Boot 3 + MySQL 8.0 + Nginx/OCI ARM64)에 통합하기 위한 최종 설계 명세.
> **기준 문서**: [`GLOSSARY.md`](../GLOSSARY.md) (`## 부킹 HQ`), [`ADR-0009`](./adr/0009-unified-role-based-auth-for-booking-hq.md), [`ADR-0010`](./adr/0010-normalized-booking-tables-and-sparse-calendar.md)
> **Wayfinder 맵**: [TWIIIINS Booking HQ 통합 설계 맵](https://github.com/choichanwoo001/Twiiiins/issues/38)

---

## 1. 범위 경계

### 1차 포함 (In scope)
- 기존 `users`·`/login`·`AdminSession` 체계를 3단계 역할(`SUPER_ADMIN` / `ADMIN` / `BOOKING`) 기반으로 확장
- 로그인 유지(Remember me: 30일, 기본 8시간) 및 `SUPER_ADMIN` 전용 계정 조회·비밀번호 초기화·대리 전환(Impersonation)
- `/team/booking/*` 독립 전체화면 레이아웃(Vue 3 지연 로딩 chunk, `.booking-hq` 스타일 격리, `EN / DE / 한국어`, 모바일 320/390px 대응)
- 공개 테이블(`concerts`, `contacts`)과 완전 분리된 업무 테이블 7개, 감사 로그, 일정 알림과 동시 저장용 잠금 테이블
- `booking_days` 희소 저장 + 실제 그레고리력(윤년·28/29/30/31일) 기반 2028+ 달력 일반화
- 레코드 단위 `@Version` 낙관적 잠금(`409 Conflict` + 최신 레코드 복구 UX)
- `SUPER_ADMIN` 전체 JSON 복원 3중 안전장치 및 `seed-data.json` 배포 후 1회 적재
- Nginx 비공개 경로 보안 헤더·볼륨 격리·OCI 일일 자동 백업 정책

### 1차 제외 (Out of scope)
- **Booking HQ → 공개 사이트 공연 게시 버튼 연동**: Booking HQ에서 공연을 확정(`Fixed`)해도 공개 `/concerts`에 자동·수동 게시하지 않고 완전 분리
- **2단계 인증(2FA)**: 1차 인증 범위에서 제외

### 후속 기능
- [Google Calendar 개인 연결](./booking-google-calendar.md)은 직접 로그인한 팀원이 본인 계정에 동의한 경우에만 활성화한다. Booking HQ 확정 공연을 각자의 TWIIIINS 전용 캘린더에 단방향으로 반영한다.

---

## 2. 역할·권한 및 인증 설계 (`ADR-0009`)

### 2.1 3단계 역할 매트릭스

| 역할 코드 (용어) | 계정 | 공개 CMS (`/admin`) | Booking HQ (`Overview`, `Calendar`, `Concerts`, `Tour windows`) | Booking HQ (`Wish concerts`, `Festival leads`, `Venues`, `Contacts`) | 감사 로그 조회 | 전체 JSON 내보내기 | 전체 JSON 복원 · 계정/역할 관리 · 대리 전환 |
|---|---|---|---|---|---|---|---|
| `SUPER_ADMIN` (최상위 관리자) | `chanwoo` | 읽기·쓰기 | 읽기·쓰기 | 읽기·쓰기 | 가능 | 가능 | **가능** |
| `ADMIN` (관리자) | `dowon`, `linus` | 읽기·쓰기 | 읽기·쓰기 | 읽기·쓰기 | 가능 | 가능 | 불가 |
| `BOOKING` (부킹 담당) | `shaggy` | **차단 (403)** | 읽기·쓰기 (허용 범위) | **차단 (403)** | **차단 (403)** | **차단 (403)** | **차단 (403)** |

### 2.2 인증·세션·대리 전환 규칙
- **`users` 테이블 확장**: `role` (`SUPER_ADMIN` | `ADMIN` | `BOOKING`), `active` (`BOOLEAN NOT NULL DEFAULT TRUE`), `last_login_at` (`TIMESTAMP NULL`). 기존 운영 관리자 계정은 마이그레이션 시 `SUPER_ADMIN`으로 승격.
- **`AdminTokenFilter` 매 요청 역할 조회**: 세션의 `username`으로 매 요청 시 `User`의 현재 `role`과 `active` 상태를 확인해 권한 부여. 비활성화되거나 역할이 변경되면 즉시 반영.
- **로그인 유지(Remember me)**:
  - 미체크(기본): 8시간 만료
  - 체크: 30일 만료
  - 로그아웃 시 `admin_sessions`에서 즉시 삭제; 비밀번호 변경·초기화·계정 비활성화 시 해당 사용자의 모든 세션 즉시 무효화.
  - 기존 `POST /api/auth/login` IP당 15분 10회 제한(`RequestThrottle`) 유지.
- **계정·비밀번호 관리**:
  - 계정 생성·역할 변경·활성화/비활성화·비밀번호 초기화는 `SUPER_ADMIN` 전용 API/관리 스크립트로 처리.
  - 일반 UI에는 로그인한 본인 비밀번호 변경(`POST /api/auth/change-password`)만 제공.
- **`SUPER_ADMIN` 대리 전환(Impersonation)**:
  - `SUPER_ADMIN`이 로그인된 상태에서 비밀번호 없이 대상 계정(`dowon`, `linus`, `shaggy`)으로 전환 가능.
  - 세션에 `actor_username`(`chanwoo`)과 `impersonated_username`(대상)을 구분 보관해 권한 검사는 `effective_username`(대상)의 역할로 수행하되, 복귀 엔드포인트로 즉시 원래 계정으로 복귀.
  - 전환 중 모든 작업의 감사 로그에 `actor_username`과 `effective_username`을 함께 기록.
- **`SecurityConfig` 경로 보호 순서 (중요)**:
  - `/api/booking/**`는 반드시 기존 `.requestMatchers(HttpMethod.GET, "/api/**").permitAll()` **앞에** 배치해 미인증 요청을 `401`로 차단하고 리소스별 역할을 강제한다.

---

## 3. MySQL 데이터 모델 및 API 계약 (`ADR-0010`)

### 3.1 전용 테이블 11개 (공개 `concerts`·`contacts`와 완전 분리)
모든 편집 테이블은 `version BIGINT NOT NULL DEFAULT 0` (`@Version`), `updated_by VARCHAR(100)`, `updated_at TIMESTAMP`를 공통으로 갖는다.

1. **`booking_days`** (가용 달력 — 희소 저장):
   - PK: `date DATE` (실제 상태나 메모가 입력된 날짜만 저장; 미기록 날짜는 UI에서 `Not specified`로 표시)
   - 주요 컬럼: `status` (`Open`, `Blocked`, `Fixed`, `Not specified`, `Hold`, `Check`, `Tour open`, `Festival target`), `availability`, `title`, `city`, `contact`, `notes`, `festival`, `private_event`, `wedding`, `fixed`, `available`
2. **`booking_concerts`** (부킹 공연 이력):
   - 주요 컬럼: `id`, `external_id`, `date`, `end_date`, `title`, `city`, `kind` (`TWIIIINS` | `Theatre`), `notes`, `needs_review`
   - 동일 날짜에 복수 공연 허용.
3. **`booking_tour_windows`** (투어 구간):
   - 주요 컬럼: `id`, `external_id`, `month`, `dates`, `status`, `occasion`, `area`, `action`
4. **`booking_wishes`** (위시 공연):
   - 주요 컬럼: `id`, `external_id`, `priority` (`High` | `Medium` | `Low`), `name`, `category` (자유 문자열+프리셋), `city`, `window_label`, `person`, `email`, `stage` (자유 문자열+프리셋), `contacted`, `booked`, `notes`, `link`
5. **`booking_festival_leads`** (페스티벌 리드):
   - 주요 컬럼: `id`, `external_id`, `name`, `dates`, `deadline`, `stage` (자유 문자열+프리셋), `city`, `notes`, `followup`, `link`
6. **`booking_venues`** (부킹 공연장):
   - 주요 컬럼: `id`, `external_id`, `year_label`, `name`, `city`, `previous_date`, `window_label`, `outreach`, `source`
7. **`booking_contacts`** (비공개 부킹 연락처):
   - 주요 컬럼: `id`, `external_id`, `organization`, `city`, `person`, `role`, `email`, `phone`, `notes`, `reference`
8. **`booking_audit_logs`** (변경 이력 감사 로그):
   - 컬럼: `id`, `occurred_at`, `actor_username`, `effective_username`, `action` (`CREATE`/`UPDATE`/`DELETE`/`RESTORE`/`IMPERSONATE_START`/`IMPERSONATE_END`), `entity_type`, `entity_id`, `before_json`, `after_json`

9. **`booking_notifications`** — 일정 변경 시 활성 수신자별로 생성하는 요약과 읽음 상태. 비공개 자료와 감사 로그 원문은 포함하지 않는다.
10. **`booking_schedule_lock`** — 날짜가 비어 있어도 공연·날짜 저장과 복원 요청의 검사 및 쓰기를 순서대로 처리하기 위한 단일 잠금 행.
11. **`booking_google_calendars`** — 사용자별 Google 연결, 암호화된 갱신 토큰과 마지막 동기화 상태. 업무 JSON 내보내기와 복원에서 제외한다.

기존 7개 업무 배열의 JSON 형식은 유지한다. 새 두 테이블은 전체 MySQL 백업에 포함되며 앱의 JSON 복원은 과거 알림을 생성하지 않는다. [일정 공유 흐름과 검증 기준](./booking-hq-collaboration-plan.md)

### 3.2 REST API 계약 (`/api/booking/**`)

| 경로 | 허용 역할 | 동작 |
|---|---|---|
| `GET /api/booking/overview` | `BOOKING`, `ADMIN`, `SUPER_ADMIN` | 요청자 역할 허용 범위의 연도·국가·도시·유형·파이프라인 통계 |
| `GET /api/booking/days?year=YYYY` (또는 `from`, `to`) | `BOOKING`, `ADMIN`, `SUPER_ADMIN` | 기간 내 기록된 날짜 목록 |
| `PUT /api/booking/days/{yyyy-MM-dd}` | `BOOKING`, `ADMIN`, `SUPER_ADMIN` | 날짜 상태·메모 upsert (`version` 검증, 충돌 시 `409`) |
| `DELETE /api/booking/days/{yyyy-MM-dd}` | `BOOKING`, `ADMIN`, `SUPER_ADMIN` | 해당 날짜 기록 삭제(`Not specified`로 비우기) |
| `POST /api/booking/days/range/preview` | `BOOKING`, `ADMIN`, `SUPER_ADMIN` | 시작일과 종료일을 포함한 1~366일의 날짜·상태·버전 조회. 요청 필드는 `from`, `to`, `status` |
| `POST /api/booking/days/range` | `BOOKING`, `ADMIN`, `SUPER_ADMIN` | 위 요청에 미리보기 결과를 `preview`로 전달. 미정일만 변경하며 충돌 시 전체 중단 후 최신 목록과 409 반환 |
| `GET/POST/PUT/DELETE /api/booking/concerts/**` | `BOOKING`, `ADMIN`, `SUPER_ADMIN` | 부킹 공연 CRUD. 겹침은 409 `CONCERT_OVERLAP`과 공연 요약 목록을 반환한다. 사용자가 확인한 목록을 `acknowledged`로 보내 재검사한다. 편집 버전 충돌은 별도 처리한다. |
| `GET /api/booking/notifications` | `BOOKING`, `ADMIN`, `SUPER_ADMIN` | 본인의 최신 알림 30건과 전체 미읽음 수 |
| `PUT /api/booking/notifications/{id}/read` | `BOOKING`, `ADMIN`, `SUPER_ADMIN` | 본인의 알림만 읽음 처리. `all=true`이면 해당 ID까지 처리하며 대리 로그인 중에는 금지 |
| `GET/POST/PUT/DELETE /api/booking/windows/**` | `BOOKING`, `ADMIN`, `SUPER_ADMIN` | 투어 구간 CRUD (`@Version` 409) |
| `GET/POST/PUT/DELETE /api/booking/wishes/**` | `ADMIN`, `SUPER_ADMIN` | 위시 공연 CRUD (`BOOKING`은 `403`) |
| `GET/POST/PUT/DELETE /api/booking/leads/**` | `ADMIN`, `SUPER_ADMIN` | 페스티벌 리드 CRUD (`BOOKING`은 `403`) |
| `GET/POST/PUT/DELETE /api/booking/venues/**` | `ADMIN`, `SUPER_ADMIN` | 공연장 CRUD (`BOOKING`은 `403`) |
| `GET/POST/PUT/DELETE /api/booking/contacts/**` | `ADMIN`, `SUPER_ADMIN` | 비공개 연락처 CRUD (`BOOKING`은 `403`) |
| `GET /api/booking/audit-logs` | `ADMIN`, `SUPER_ADMIN` | 변경 이력 조회 (`BOOKING`은 `403`) |
| `GET /api/booking/export` | `ADMIN`, `SUPER_ADMIN` | 시제품 JSON 호환 전체 백업 다운로드 |
| `POST /api/booking/restore/preview` | `SUPER_ADMIN` | 원문을 검증하고 일곱 배열의 유효 건수만 반환. DB 쓰기·스냅샷·감사 기록 없음 |
| `POST /api/booking/restore` | `SUPER_ADMIN` | 같은 원문을 다시 검증한 후 전체 JSON 복원 (3중 안전장치 적용) |
| `GET/POST /api/auth/users/**`, `POST /api/auth/impersonate`, `POST /api/auth/impersonate/exit` | `SUPER_ADMIN` | 계정 목록·생성·역할·비밀번호 초기화·대리 전환 |
| `POST /api/auth/change-password` | 로그인 사용자 본인 | 본인 비밀번호 변경 + 기존 세션 무효화 |

### 3.3 동시 수정 충돌 (`409 Conflict`)
- 수정·삭제 요청에 `version` 불일치가 감지되면 서버는 `409 Conflict`와 함께 최신 레코드를 반환한다.
- 프런트엔드는 모달을 닫지 않고 충돌 경고와 `[최신 내용 불러오기]` / `[편집 취소]`를 제공한다(조용히 덮어쓰기 금지).

---

## 4. 프런트엔드 UI·모바일·다국어 설계

- **라우팅**: `/team/booking` 하위 8개 서브 라우트(`/overview`, `/calendar`, `/concerts`, `/windows`, `/wishes`, `/venues`, `/contacts`, `/data`), `meta: { requiresAuth: true, hideSiteChrome: true }`.
- **코드 분리 및 상태**: 지연 로딩 `BookingLayout.vue` + `useBookingStore`(Pinia). 공개 사이트 초기 번들에 영향 없음.
- **스타일 격리·글꼴**: `.booking-hq` 스코프로 시제품 디자인(`#FFFFFF` / `#111111` / `#943C32`) 격리. `frontend/src/assets/fonts`의 기존 셀프호스팅 Jost 재사용 + Noto Sans KR / 시스템 산세리프 폴백.
- **모바일(320/390px)**: 가로 스크롤 없음, 하단 탭 바, 테이블→카드 보기, 바텀시트 모달.
- **역할별 UI 분기**:
  - `SUPER_ADMIN`: `/admin` 전환 버튼 + 대리 전환 드롭다운 + 전환 중 최상단 고정 복귀 배너 + `Data & sharing` 내 내보내기·복원·계정 관리.
  - `ADMIN`: `/admin` 전환 버튼 + 8개 탭 전체 + `Data & sharing` 내 내보내기·본인 비밀번호 변경.
  - `BOOKING`: `/admin` 버튼 및 금지 탭 4개 숨김, 금지 URL 직접 입력 시 `/team/booking/overview`로 리다이렉트. 하단 탭은 `Overview`, `Calendar`, `Concerts`, `Tour windows`, `계정(비밀번호 변경·로그아웃)` 5칸.
- **실제 그레고리력 2028+ 달력**: 연도·월 기준 실제 일수(윤년 29일 포함 28/29/30/31일)와 실제 요일 동적 계산, 연도 제한 없는 이동, 미기록 날짜 클릭 시 upsert 편집 및 `[비우기(미지정)]` 삭제.
- **다국어**: `frontend/src/booking/i18n.js` (`en`, `de`, `ko`), `localStorage('twiiiins_booking_lang')` 독립 저장. DB 상태 코드는 영어 고정.

---

## 5. 초기 데이터 적재, 복원 안전장치, 운영 보안 및 백업

### 5.1 초기 데이터 적재 (`seed-data.json`)
- `seed-data.json`은 비공개 개인정보를 포함하므로 **Git 저장소 및 공개 정적 경로에 커밋 금지**.
- 배포 완료 후 `SUPER_ADMIN`(`chanwoo`)이 `POST /api/booking/restore`로 1회 적재하고 기준 건수를 대조한다:
  - `days` 211 (2027년 유효 기록, 빈 154일 제외), `history` 70 (`TWIIIINS` 58 / `Theatre` 12), `wishes` 26, `leads` 16, `venues` 13, `contacts` 6, `windows` 35.
- 확인 대기 항목(`hist-015 Oberhofen`의 `needsReview: true`, `2027-05-23 Fulda U1` 메모, 자동 분류 `kind`)은 플래그·메모를 그대로 유지해 오픈 후 팀이 직접 수정한다.

### 5.2 JSON 복원 3중 안전장치

파일을 선택한 뒤 **건수 미리보기**를 눌러야 서버로 전송한다. 미리보기와 전체 복원은 같은 검증을 거친다. 공백뿐인 미기록 날짜는 건너뛰고, 같은 날짜가 반복되면 마지막 유효 행만 남긴다. 파일을 바꾸거나 복원에 실패하면 다시 미리보기를 실행한다. 미리보기는 입력값을 검사하며 실제 DB 저장까지 보장하지 않는다.
1. 덮어쓰기 직전 현재 DB 상태를 서버 비공개 경로(`./private_backups:/app/private_backups`, Nginx 미마운트)에 자동 스냅샷 저장.
2. JSON 스키마·필수 키·용량(3MB 이하) 검증 통과 시에만 단일 MySQL 트랜잭션으로 교체(실패 시 전체 롤백).
3. UI 건수 비교 미리보기 + 명시적 확인 + 감사 로그(`RESTORE`) 기록.

### 5.3 Nginx·인프라 보안 및 일일 백업
- `aws/nginx/nginx.conf`:
  - `location ^~ /team/`: `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` + `try_files $uri /index.html;`.
  - `location ^~ /api/booking/`: 백엔드 프록시 + `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`.
- `robots.txt`: `Disallow: /team/`, `Disallow: /api/booking/`.
- `docker-compose.yml`: `backend`에만 `./private_backups:/app/private_backups` 마운트 (Nginx 마운트 금지).
- **OCI 일일 자동 백업**: 매일 새벽 4시(KST) cron으로 전체 MySQL DB(`mysqldump | gzip`)를 `700`/`600` 권한 비공개 디렉터리에 저장(일일 14일 + 월간 6개월 보존), 정기 오프사이트 사본 보관 및 복구 리허설 절차 문서화.

---

## 6. 배포 전 필수 검증 게이트

1. **마이그레이션 멱등성**: `scripts/migrate-booking.sql`을 격리 MySQL 8.0에서 2회 이상 재실행하고 기존 `users`(기존 계정 `SUPER_ADMIN` 승격)·`concerts`·`contacts` 무손실 확인.
2. **백엔드 통합 테스트**:
   - 미인증 `/api/booking/**` → `401`
   - `BOOKING`(`shaggy`)의 금지 리소스(`wishes`, `leads`, `venues`, `contacts`, `audit-logs`, `export`, `restore`, `/api/admin/**`) → `403`
   - `ADMIN`(`dowon`/`linus`)의 `restore`·계정 관리·대리 전환 → `403`, `export`·8개 영역 → `200`
   - `@Version` 동시 수정 충돌 → `409` + 최신 레코드 반환
   - `SUPER_ADMIN` 대리 전환·복귀 및 `booking_audit_logs`에 `actor_username` + `effective_username` 기록 확인
   - JSON 복원 3중 안전장치(사전 스냅샷 생성, 잘못된 JSON 시 전체 롤백)
3. **Playwright E2E (1366px + 320/390px)**:
   - 3단계 역할 로그인·리다이렉트·금지 URL 차단, 로그인 유지(30일), 2028+ 윤년(예: 2028-02-29) 달력 편집·삭제, `EN/DE/한국어` 전환, 가로 스크롤 0 확인.
4. **공개 사이트 회귀**: `/concerts`, `/news`, `/contact`, `/admin` 정상 동작 및 공개 번들·경로에 부킹 데이터 미노출 확인.
