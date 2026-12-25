# Twiiiins Studio (`studio.twiiiins.com`)

**집 서버 설치는 [Windows 관리자 설치 안내](INSTALL.md)를 따릅니다.** 관리자 ID와 비밀번호로 로그인하고 Cloudflare Tunnel로 집 서버에 직접 연결합니다. 운영 OCI는 경유하지 않습니다. 아래 Cloudflare Access 절차는 다른 배포 방식입니다.

본 사이트(`twiiiins.com`)와 격리되어 집 홈서버에서 실행되는 자동 수정 스튜디오 앱입니다 ([docs/studio-v2-spec.md](../docs/studio-v2-spec.md), [ADR-0006](../docs/adr/0006-isolate-site-editor-studio-app.md)).

- **디자인 테마:** Obsidian Studio (`#111113` / `#17171A` 다크 크롬 + `#C4A484` 웜 브론즈 포인트 + `#FFFFFF` 밝은 프리뷰 캔버스)
- **구조:**
  - `studio/server`: Node.js Express 백엔드 (독립 HttpOnly 세션 인증, `EDITOR`/`DEVELOPER` RBAC, 단일 작업 잠금과 SQLite 재시작 복구, 로컬 Codex CLI와 선택형 Claude API 클라이언트, 파괴적 작업 이중 방어, Telegram 4등급 알림, append-only 감사 로그)
  - `studio/web`: Vue 3 + Vite Split View 프론트엔드

## 로컬 Codex CLI 실행

Node.js 24와 최신 Codex CLI를 사용합니다. 저장소 루트에서 처음 한 번 의존성을 설치합니다.

```powershell
npm --prefix frontend ci
npm --prefix studio/server ci
npm --prefix studio/web ci
codex login status
# 로그인하지 않았다면 codex login에서 ChatGPT로 로그인
```

로컬 기본값은 `STUDIO_AI_PROVIDER=codex`입니다. 기존 `studio/.env`에 다른 제공사를 지정했다면 값을 바꾸고 서버를 다시 시작하세요. Codex CLI는 Studio를 실행한 OS 계정의 ChatGPT 로그인을 사용합니다. 별도 API 키 없이 OpenAI에 연결하며 해당 계정의 Codex 사용량 한도가 적용됩니다. 기존 데스크톱 대화나 개인 모델 설정은 가져오지 않습니다.

### 개발 PC에서 안전하게 체험하기

프로젝트 루트에서 아래 명령을 실행합니다. Windows에서는 `powershell -NoProfile -File .\studio\start-homeserver.ps1`로도 실행할 수 있습니다. CLI 탐색에 실패하면 네이티브 실행 파일의 절대 경로를 환경 변수 `STUDIO_CODEX_BIN`에 지정합니다.

~~~powershell
npm --prefix frontend exec -- playwright install chromium
npm --prefix studio/server run local
~~~

[Studio 로컬 체험](http://127.0.0.1:5185)은 127.0.0.1의 5185번 포트에서만 열립니다. 정적 미리보기는 5186번입니다. 두 포트를 함께 변경하려면 `STUDIO_LOCAL_PORT`를 지정합니다. 개발 로그인은 이 PC에서만 사용하고 터널이나 프록시로 공유하지 않습니다.

최초 실행 시 `.local/studio-demo/site`에 현재 프런트엔드 소스와 테스트를 복사하고 의존성 디렉터리를 연결합니다. 이 체험용 저장소는 자체 main, develop, aistudio 브랜치를 가지며 원격 저장소가 없습니다. 이후 실행은 기존 체험 내용을 그대로 사용합니다. 원본 프로젝트에 변경을 복사하지 않습니다. 이력은 `.local/studio-demo/data/studio.sqlite`에 저장합니다. 체험 자료를 보존하려면 서버 종료 후 전체 `.local/studio-demo`를 백업합니다.

### 수정 흐름과 복구

1. **AI 채팅**은 최근 문답 6개와 선택 요소 이름을 보내며 임시 세션에서 답합니다. **사이트 수정**은 선택한 공개 Vue 파일 또는 현재 페이지와 번역 사전을 사용합니다. 대화와 관련 코드가 OpenAI에 전송됩니다. 개인정보와 비밀값을 입력하지 마세요.
2. 요청을 분석하고 계획, 유지할 내용, 완료 조건과 수정 범위를 제안합니다. 추가 메시지로 계획을 고칠 수 있습니다. 데이터 변경, 인증, 배포와 백엔드 변경은 개발자 검토 상태로 보류합니다. 자동 발송은 하지 않습니다.
3. 계획 ID와 기준 커밋이 일치할 때만 수정합니다. Codex가 읽기 전용으로 구조화한 교체안을 내면 서버가 허용 파일, 원문 및 위험 표현을 검사합니다. 별도 Codex 세션에서 완료 조건과 변경 내용을 검토합니다. 셸, 앱, 플러그인과 웹 검색을 사용하지 않습니다.
4. 단순 수정은 최대 5분에 재시도 1회입니다. 디자인은 20분, 기능은 45분, 오류는 30분이며 각각 최대 3회 재시도합니다. 개별 CLI 호출은 최대 120초입니다. Vite 빌드 후 Chromium으로 영어 1366px, 독일어 390px, 영어 768px에서 화면을 확인합니다. 계획에 있는 상호작용은 PC에서 검사합니다. 단순 수정 이외에는 관련 Vitest 테스트도 실행합니다. 이는 전체 CI를 대신하지 않습니다.
5. 통과한 버전만 체크포인트 커밋으로 만들고 정적 미리보기를 교체합니다. **변경 전**은 작업 시작 시점입니다. **나란히 비교**로 확인하고 추가 요청을 보내면 다시 계획 승인을 받습니다. **로컬 수정 승인**은 검증한 정확한 커밋만 승인하고 작업을 마칩니다.
6. **중단**은 진행 중인 실행을 멈추고 잠금을 유지합니다. **이어서 진행**은 중단된 수정을 남은 재시도 범위에서 재개합니다. **복원**은 진행 중인 작업의 선택 버전을 새 커밋으로 다시 검증합니다. **취소**는 시작 시점의 파일을 복구하고 잠금을 해제합니다. 운영 DB와 이미 배포한 사이트는 영향을 받지 않습니다.
7. SQLite는 기존 studio-state.json과 audit-logs.jsonl을 처음 한 번 가져오고 원본을 남깁니다. 작업 문서 단위로 메시지, 계획, 승인, 세션 ID, 조건, 검증 결과, 사용량과 버전을 함께 저장합니다. 감사 로그는 별도 테이블입니다. 실행 중 재시작하면 일시 중단되며 다음 작업 전 변경 파일의 해시를 확인합니다. 외부 편집이나 브랜치 불일치는 덮어쓰지 않습니다. 오래된 작업은 자동으로 잠금 해제하지 않습니다. 서버 인스턴스는 하나만 실행합니다.

### 전용 서버 저장소와 권한

실제 전용 서버에서 AI 수정을 활성화할 때는 Git과 Chromium 설치 후 깨끗한 main 체크아웃에서 한 번만 `node studio/server/src/git/workspace.js`를 실행합니다. 기존 develop을 보존하고 필요한 로컬 브랜치만 만들어 aistudio로 전환합니다. 개발자의 작업 중인 체크아웃에서 실행하지 않습니다. 원격이 있으면 작업 시작과 최종 승인 시 origin/main을 확인합니다. 안전한 전진 병합만 자동 적용하며 양쪽 모두 수정된 경우 개발자 확인을 요청합니다. main과 develop에는 기록하지 않습니다. 전용 서버에서 공개 PR 기능을 따로 켜면 최종 승인 후 aistudio로 검토를 요청합니다. GitHub 병합 이후 기존 OCI 배포 결과를 확인합니다.

Studio가 프로젝트 AGENTS.md와 선택한 `.agents/skills/studio-*/SKILL.md`를 직접 읽어 CLI에 전달합니다. 개인 홈의 지침과 플러그인을 자동 실행하지 않습니다. 요청, 승인, 파일 쓰기, 검증, 복구 시점의 서버 검사는 항상 적용합니다. 관리자 PC에서는 Codex가 사용하는 OS 계정에 운영 DB, 배포 키와 관리자 비밀값 접근 권한을 주지 않습니다. 미리보기에서 실행되는 코드는 신뢰하기 전에 개발자 검토를 거칩니다.

추가 방어용 Codex 네이티브 PreToolUse 훅은 기본으로 꺼져 있습니다. 전용 CLI 홈에 로그인해 사용할 때만 `node studio/server/src/codex/hooks.js` 출력과 reject-tool.js를 검토한 뒤 해당 홈의 hooks.json에 설정합니다. 개인 설정을 덮어쓰지 않습니다. 전용 CLI에서 `/hooks`로 신뢰를 검토하고 `CODEX_HOME` 절대 경로 및 `STUDIO_CODEX_NATIVE_HOOKS=true`를 설정합니다. 서버는 예상한 훅과 일치하지 않으면 실행을 거부합니다. 신뢰 승인을 우회하지 않습니다. 서버 검사와 읽기 전용 권한은 훅 설정과 무관하게 유지됩니다.

### 로컬 검증 명령

~~~powershell
npm --prefix studio/server test
npm --prefix studio/web run build -- --outDir dist-local
node studio/server/test/workflow-browser.mjs
# 아래 두 테스트는 실제 Codex와 통신하고 계정 사용량을 소모합니다.
node studio/server/test/live-workflow.mjs
node studio/server/test/live-workflow.mjs --feature
~~~

## 선택 사항 · Cloudflare Access 모드

기본값은 **외부 터널 끔, 서버 AI 끔, Git 푸시 끔**입니다. 로컬용 `studio/.env`와 별도로 `studio/.env.access`를 사용합니다. 배포용 서버는 개발 계정과 로컬 세션 쿠키를 사용하지 않습니다.

| 주소 | 용도 |
| --- | --- |
| `studio.twiiiins.com` | Studio 화면과 `/api/studio/` |
| `preview-studio.twiiiins.com` | 마지막 빌드에 성공한 미리보기와 읽기 전용 예시 데이터 |
| `127.0.0.1:4180` | 두 주소가 공통으로 사용하는 Nginx 입구 |
| `127.0.0.1:4170` | Windows 내부 API와 `/health` 상태 확인 |

미리보기 코드가 관리자 화면 또는 API에 직접 접근하지 못하도록 두 호스트를 분리합니다. Nginx는 원래 호스트와 `Cf-Access-Jwt-Assertion`을 전달하고 쿠키와 Authorization 헤더는 제거합니다. Express는 화면, 정적 파일과 API에 대해 Access 공개 키로 서명, 발급자, 애플리케이션 대상, 유효 시간과 관리자 이메일을 검증합니다. 내부 상태 확인 경로는 게이트웨이에서 차단합니다. 관리자는 기존 `DEVELOPER` 역할 하나로 매핑합니다.

### 집 서버 없이 가능한 검증

저장소 루트에서 최신 Node.js 24와 앞의 의존성 설치 명령을 사용합니다. 테스트는 로컬에서 임시 발급한 JWT를 사용합니다. 실제 로그인이나 DNS 변경은 없습니다.

~~~powershell
npm --prefix studio/server test
powershell -NoProfile -File .\studio\manage-access.ps1 Build
node studio/server/test/access-browser.mjs
# Docker Desktop과 Playwright Chromium이 있으면 Nginx 경유로도 확인
node studio/server/test/access-browser.mjs --gateway
~~~

브라우저 검증은 기본적으로 AI 응답을 모의 처리합니다. `--live-chat`을 추가하면 이 PC의 Codex로 짧은 테스트 질문을 한 번 전송합니다. `Build`는 배포용 Studio 웹 번들과 별도 미리보기를 만듭니다. 미리보기는 `frontend/dist-studio`의 두 폴더를 교대로 사용합니다. 빌드 실패 시 직전 프리뷰와 원본을 유지합니다.

### 집에서 진행할 설정

1. Cloudflare Zero Trust에서 Self-hosted Access 애플리케이션 하나에 위 두 호스트의 전체 경로를 추가합니다. 이메일 일회용 PIN을 켜고 Allow 정책에는 관리자 이메일 한 개만 지정합니다. Bypass와 전체 도메인 허용 정책은 두지 않습니다. 세션은 최대 24시간으로 설정합니다. 서버도 발급 후 24시간과 토큰 만료 시각 중 먼저 도달한 시각까지 허용합니다.
2. `studio/.env.access.example`을 `studio/.env.access`로 복사합니다. 팀 도메인에서 `cloudflareaccess.com` 앞에 오는 이름만 `CF_ACCESS_TEAM`에, 애플리케이션의 64자리 AUD 태그를 `CF_ACCESS_AUD`에 넣습니다. `STUDIO_ADMIN_EMAIL`은 Access 정책의 이메일과 동일해야 합니다. 실제 값은 저장소에 커밋하지 않습니다.
3. 전용 Windows 일반 사용자 계정에 작업 폴더와 `studio/run` 권한을 부여합니다. 예약 작업 계정에서 실행 가능한 Node.js와 Windows용 Nginx를 설치하고 `STUDIO_NGINX_BIN`을 실제 경로로 바꿉니다. `Build`와 `Check`가 성공하기 전까지 터널은 꺼 둡니다. 4170과 4180은 다른 프로그램이 점유하지 않아야 합니다.
4. 외부 연결 승인 후 고정 Cloudflare Tunnel을 준비합니다. 두 호스트를 각각 `http://127.0.0.1:4180`으로 연결하고 원래 Host를 유지합니다. `cloudflared`의 `--token-file` 지원 버전을 사용합니다. `studio/run/tunnel.token`은 서버 실행 계정만 읽을 수 있게 설정합니다. `STUDIO_CLOUDFLARED_BIN`을 확인하고 `STUDIO_TUNNEL_ENABLED=true`로 변경합니다. 임시 공개 터널은 생성하지 않습니다.
5. AI 사용 주체와 인증 수단을 확인하기 전에는 `STUDIO_SERVER_AI_ENABLED=false`를 유지합니다. 이 상태에서는 채팅·수정 요청이 차단됩니다. 현재 연결은 Codex CLI의 ChatGPT 로그인 방식을 사용합니다. 계정 주체가 승인된 환경에서만 전용 Windows 계정으로 `codex login status`를 확인하고 `STUDIO_CODEX_BIN`과 `STUDIO_SERVER_AI_ENABLED=true`를 설정합니다. 개인 인증 파일을 공유하지 않습니다. 별도 API 키 인증은 이 구성에 포함되지 않습니다.
6. Windows 작업 스케줄러에 등록한 뒤 관리자 로그인, 미등록 이메일 거부, 미리보기, 로그아웃, 재부팅 후 자동 시작과 재연결을 검증합니다. 미리보기 인증 쿠키가 없으면 화면의 새 탭 링크로 인증하고 다시 연결합니다. 웹 세션 종료는 `/cdn-cgi/access/logout`을 사용합니다. 관리자 변경 시 정책과 서버 이메일을 함께 갱신하고 기존 Access 세션을 철회합니다.

### Windows 작업 관리

~~~powershell
# 저장소 루트에서 실제 집 서버 설정 후 실행
.\studio\manage-access.ps1 Build
.\studio\manage-access.ps1 Check
.\studio\manage-access.ps1 Install
.\studio\manage-access.ps1 Start
.\studio\manage-access.ps1 Status
~~~

`Install`은 부팅 시 실행할 작업을 등록합니다. 관리자 PowerShell에서 전용 Windows 계정의 자격 증명을 시스템 창에 입력합니다. `Start`는 즉시 시작하고 `Stop`은 중지합니다. `Uninstall`은 예약 작업만 제거합니다. `Run`은 예약 작업 없이 감독 프로세스를 실행하므로 `Start`와 동시에 사용하지 않습니다. 자식 프로세스가 종료되면 5초 후 재시작합니다. 감독 프로세스가 실패하면 작업 스케줄러가 1분 간격으로 최대 10회 재시도합니다. 실행 로그는 `studio/run`에 남습니다. `Status`는 내부 API와 게이트웨이 차단 응답을 확인하며 외부 도메인 로그인은 별도 검증합니다.

### Docker 대안

`Build`와 `.env.access` 준비 후 `docker compose -f studio/docker-compose.yml up -d --build`로 로그인과 미리보기 전용 환경을 실행할 수 있습니다. 저장소는 읽기 전용이고 컨테이너의 AI 실행과 Git 푸시는 비활성화됩니다. 터널을 별도로 승인한 뒤 `--profile tunnel`을 사용할 때는 내부 주소 `http://studio-gateway:80`을 사용합니다. Windows용 실행 파일이나 개인 Codex 자격 증명을 컨테이너로 복사하지 않습니다.
