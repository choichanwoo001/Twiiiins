# Windows 집 서버와 Cloudflare Tunnel

관리자 화면과 미리보기는 집 서버에서 실행합니다. 두 전용 호스트의 HTTPS 요청만 Cloudflare Tunnel을 통해 Windows의 `127.0.0.1:4170`으로 전달합니다. 운영 OCI, 공유기 포트, 메인 사이트의 DNS와 인증서는 변경하지 않습니다. 로그인은 Studio 관리자 계정을 사용합니다.

아래 명령의 RemoteSigned는 해당 PowerShell 프로세스에만 적용됩니다. 조직 정책으로 실행이 차단되면 관리자에게 확인하세요.

## 1. Windows에서 설치 준비

전용 일반 Windows 사용자 프로필에 Git for Windows와 Node.js 24 LTS를 설치합니다. 이 계정으로만 접근 가능한 새 폴더에서 실행합니다. 코드 검토 중에는 PR 브랜치로 설치 준비까지만 진행할 수 있습니다.

~~~powershell
git clone --branch codex/studio-home-admin https://github.com/choichanwoo001/Twiiiins.git Twiiiins-Studio
Set-Location Twiiiins-Studio
powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\studio\setup-admin.ps1
~~~

설치 프로그램은 의존성과 Chromium 설치, 웹·미리보기 빌드, 관리자 한 명 등록, 설정 검사를 수행합니다. 비밀번호 입력은 표시되지 않습니다. 비밀번호 관리자에서 생성한 16자 이상 비밀번호를 사용하세요. 저장되는 것은 무작위 salt와 scrypt 해시입니다. 재실행 시 계정을 유지합니다. 설치만으로 외부 연결, AI, GitHub 푸시, 자동 시작이 켜지지 않습니다.

`studio/run`, `studio/server/data`, `.env.access`, Codex 홈은 공유하지 않습니다. 로그인은 한 번에 한 세션이며 새 로그인, 서버 재시작, 로그아웃 또는 8시간 뒤 만료됩니다. 15분 동안 8회 실패하면 해당 계정의 시도가 제한됩니다. 계정 복구 시 서버를 중지하고 `studio/run/admin.json`을 보호된 백업 위치로 옮긴 뒤 `node studio/server/src/admin.js`를 실행합니다.

## 2. 검토와 병합 후 서버 활성화 준비

아직 설치하지 않았다면 위 clone 명령에서 `--branch codex/studio-home-admin`을 빼고 main으로 설치합니다. PR 브랜치로 준비했다면 작업을 시작하기 전에 깨끗한 상태에서 아래 명령으로 전환합니다.

~~~powershell
git fetch origin
git switch main
git merge --ff-only origin/main
powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\studio\setup-admin.ps1
node studio/server/src/git/workspace.js
~~~

마지막 명령은 깨끗한 전용 main에서 한 번만 실행합니다. develop과 aistudio를 준비하고 aistudio로 전환합니다. 자동 수정은 aistudio에서만 진행합니다. Windows 계정에 최신 Codex CLI를 설치하고 같은 계정에서 전용 홈으로 로그인합니다.

~~~powershell
$env:CODEX_HOME = Join-Path $env:LOCALAPPDATA 'TwiiiinsStudio\codex'
New-Item -ItemType Directory -Force -Path $env:CODEX_HOME | Out-Null
codex login
codex login status
~~~

본인의 ChatGPT 계정으로 로그인합니다. `studio/.env.access`의 `CODEX_HOME`에는 위 절대 경로를, `STUDIO_CODEX_BIN`에는 실제 codex.exe의 절대 경로를 지정합니다. npm 설치본은 패키지의 vendor 디렉터리 아래 네이티브 실행 파일을 사용합니다. CLI 버전 변경 시 경로와 지원 옵션을 확인하세요. `STUDIO_SERVER_AI_ENABLED=true`로 설정합니다. 선택형 네이티브 훅은 [README](README.md)의 신뢰 절차를 따릅니다. 서버에 로그인한 뒤에는 개인 PC에서 Codex 앱을 켜 둘 필요가 없습니다.

## 3. 집 서버에 Cloudflare Tunnel 연결

1. Cloudflare에서 두 호스트를 게시할 수 있는지 먼저 확인합니다. 네임서버 이전이나 운영 DNS 변경이 필요하면 중단하고 Studio 전용 도메인 사용을 별도 검토합니다. 현재 서버는 아래 두 호스트만 허용합니다.
2. Windows에 `--token-file`을 지원하는 cloudflared를 설치합니다. Cloudflare에서 전용 원격 관리 터널을 만들고 아래 두 호스트만 게시합니다. HTTP Host Header 재정의는 비워 두고 두 호스트에 HTTPS 강제 및 캐시 우회를 적용합니다. 기존 운영 도메인이나 와일드카드를 연결하지 않습니다.

   | 호스트 | 서비스 |
   | --- | --- |
   | studio.twiiiins.com | http://127.0.0.1:4170 |
   | preview-studio.twiiiins.com | http://127.0.0.1:4170 |

3. 설치 프로그램이 접근을 제한한 `studio/run/tunnel.token` 파일에 토큰 값만 한 줄로 저장합니다. 토큰은 커밋하거나 명령줄에 넣지 않습니다. 별도 Windows 터널 서비스는 설치하지 않습니다.
4. `studio/.env.access`에서 `STUDIO_CLOUDFLARED_BIN`에 cloudflared.exe의 절대 경로를 지정하고 `STUDIO_TUNNEL_ENABLED=true`로 설정합니다. 관리자 모드는 Cloudflare Access 방식의 4180 포트를 사용하지 않습니다.
5. 아래 Check와 Run 후 외부 브라우저에서 관리자 로그인, 로그인 전 미리보기 접근 거부, 로그인 후 미리보기와 로그아웃을 확인합니다. 외부 연결을 중지하려면 Run 또는 예약 작업을 중지하고 `STUDIO_TUNNEL_ENABLED=false`로 변경한 뒤 다시 시작합니다.

## 4. Windows 시작과 점검

~~~powershell
powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\studio\manage-access.ps1 Check
powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\studio\manage-access.ps1 Run
~~~

전용 일반 계정의 다른 터미널에서 `Status`로 내부 상태를 확인합니다. 외부 브라우저에서 관리자 로그인, 미리보기, 채팅, 로그아웃을 확인합니다. 수동 실행을 종료하고 자동 시작이 필요하면 [작업 관리](README.md#Windows-작업-관리)의 Install과 Start를 사용합니다. Check는 전용 일반 계정에서 실행합니다. Install은 관리자 PowerShell에서 검토한 스크립트로 실행하고, 자격 증명 창에서 폴더를 소유한 전용 계정을 컴퓨터이름\사용자이름 형식으로 입력합니다. 등록 시에는 개인 파일을 읽지 않으며 기동 시 전용 계정으로 다시 검사합니다. 재부팅 후 외부 접속과 터널 재연결도 확인합니다.

## 5. GitHub 검토 요청

기본값은 `STUDIO_PR_ENABLED=false`입니다. 켜기 전에 **main 보호 규칙에 required 검사와 승인자 1명 이상을 설정**하고 승인 가능한 다른 개발자 계정을 확보합니다. GitHub CLI와 Git HTTPS 자격 증명은 전용 계정으로 설정하고 이 저장소의 코드 및 PR 쓰기, 검사·Actions 읽기에 한정합니다. `gh auth status`와 `git remote get-url origin`을 확인합니다. `STUDIO_GIT_PUSH_ENABLED=false`는 그대로 유지합니다.

활성화 후 미리보기에서 공개 PR을 명시적으로 승인하면 서버가 최종 파일만 단일 커밋으로 만들고 aistudio에 전송합니다. 검토 브랜치는 main 기준이며 develop은 개발자용으로 보존합니다. 채팅·체크포인트 이력은 보내지 않습니다. GitHub에서 검토 후 병합해야 기존 운영 배포가 시작됩니다. Studio에서 **검토 및 배포 상태 확인**을 누르면 해당 병합 커밋의 배포 워크플로 성공 여부를 확인합니다. 배포 실패는 개발자가 대응하고 동일한 커밋의 재실행 결과를 확인합니다.

브랜치 삭제 없이 다음 작업으로 이어가려면 GitHub의 일반 merge commit을 사용합니다. squash 병합이나 미병합 종료 후에는 개발자가 해당 PR의 원격 aistudio 브랜치에 다른 변경이 없는지 확인하고 GitHub에서 정리합니다. Studio는 강제 푸시하지 않습니다. 닫힌 PR은 상태 확인 후 취소하여 원래 파일로 복구합니다. PR 번호를 받기 전 실패하면 원격에 미반영 변경과 해당 PR이 없는지 확인한 후 취소할 수 있습니다. 전송 여부가 불확실하면 동일 승인본으로 재시도하고, 이미 전송한 브랜치는 개발자가 검토합니다. 운영 버전이 달라졌거나 검토 요청의 커밋이 바뀌면 자동 진행을 중지합니다.
