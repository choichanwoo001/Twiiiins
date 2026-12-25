# Windows 집 서버와 OCI 연결

Studio 사용자는 한 명입니다. 외부 브라우저는 `https://studio.twiiiins.com`에 로그인하고, 미리보기는 `https://preview-studio.twiiiins.com`에서 실행합니다. 두 주소의 HTTPS는 OCI Nginx에서 종료합니다. 집 서버가 OCI로 여는 역방향 SSH 연결을 통해서만 Nginx가 Windows의 127.0.0.1:4170에 접근합니다. Cloudflare, 공유기 포트 개방, 집 고정 IP, 클라이언트 앱은 필요하지 않습니다. OCI 관리자는 프록시를 제어할 수 있으므로 신뢰하는 서버에서만 운영합니다.

## 1. Windows에서 설치 준비

전용 일반 Windows 사용자 프로필에 Git for Windows, Node.js 24 LTS, Windows OpenSSH 클라이언트를 설치합니다. 이 계정으로만 접근 가능한 새 폴더에서 실행합니다. 코드 검토 중에는 PR 브랜치로 설치 준비까지만 진행할 수 있습니다.

~~~powershell
git clone --branch codex/studio-home-admin https://github.com/choichanwoo001/Twiiiins.git Twiiiins-Studio
Set-Location Twiiiins-Studio
powershell -NoProfile -File .\studio\setup-admin.ps1
~~~

설치 프로그램은 의존성과 Chromium 설치, 웹·미리보기 빌드, 관리자 한 명 등록, 전용 SSH 키 생성과 설정 검사를 수행합니다. 비밀번호 입력은 표시되지 않습니다. 비밀번호 관리자에서 생성한 16자 이상 비밀번호를 사용하세요. 저장되는 것은 무작위 salt와 scrypt 해시입니다. 재실행 시 계정과 키를 유지합니다. 운영 계정과 개인 PC의 SSH 키는 사용하지 않습니다. 설치만으로 외부 연결, AI, GitHub 푸시, 자동 시작이 켜지지 않습니다.

`studio/run/tunnel_key.pub`만 OCI 관리자에게 전달합니다. `studio/run`, `studio/server/data`, `.env.access`, Codex 홈은 공유하지 않습니다. 로그인은 한 번에 한 세션이며 새 로그인, 서버 재시작, 로그아웃 또는 8시간 뒤 만료됩니다. 15분 동안 8회 실패하면 해당 계정의 시도가 제한됩니다. 계정 복구 시 서버를 중지하고 `studio/run/admin.json`을 보호된 백업 위치로 옮긴 뒤 `node studio/server/src/admin.js`를 실행합니다.

## 2. 검토와 병합 후 서버 활성화 준비

아직 설치하지 않았다면 위 clone 명령에서 `--branch codex/studio-home-admin`을 빼고 main으로 설치합니다. PR 브랜치로 준비했다면 작업을 시작하기 전에 깨끗한 상태에서 아래 명령으로 전환합니다.

~~~powershell
git fetch origin
git switch main
git merge --ff-only origin/main
powershell -NoProfile -File .\studio\setup-admin.ps1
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

## 3. OCI 관리자 작업

운영 변경 승인을 받은 뒤에만 진행합니다. 두 서브도메인의 A·AAAA 레코드와 인증서 발급 가능 여부, 실제 배포 디렉터리, Docker 사용자 매핑, SSH 설정을 확인합니다. 사이트의 배포 작업은 저장소 전체를 OCI로 복사하지 않으므로 검토한 `studio/oci/ssh-match.conf`와 `studio/nginx/oci.conf`를 별도로 준비합니다.

1. Linux에 홈 디렉터리와 로그인 셸이 없는 전용 `studio-tunnel` 사용자를 만듭니다. `/etc/ssh/studio-tunnel.pub`에 전달받은 공개키 한 줄만 설치합니다. 소유자는 root, 파일 권한은 0644입니다. 사용자에게 sudo 또는 Docker 권한을 주지 않습니다.
2. `studio/oci/ssh-match.conf`를 `/etc/ssh/sshd_config`의 **맨 끝**에 추가합니다. 기존 관리자 세션을 유지한 채 `sudo sshd -t`와 `sudo sshd -T -C user=studio-tunnel,addr=127.0.0.1,host=localhost`로 결과를 확인한 뒤 SSH 서비스를 reload합니다. MaxSessions 0, TCP 전달 차단, 원격 Unix 소켓만 허용하는 구성입니다. 원격 Unix 소켓 경로는 해당 계정의 파일 권한으로 제한합니다.
3. OCI 앱 루트에서 아래 디렉터리를 준비합니다. 기존 Nginx 컨테이너의 실제 그룹 번호를 사용합니다. setgid 디렉터리와 소켓 권한 0660으로 Nginx가 접속합니다. Nginx 설정 디렉터리는 root만 쓸 수 있어야 합니다. 이 PR의 Compose와 Nginx 설정이 운영에 반영되면 두 경로가 읽기 전용으로 마운트됩니다.

~~~bash
sudo install -d -m 0755 /srv/twiiiins-studio/nginx
sudo install -d -m 2750 -o studio-tunnel -g "$(docker compose exec -T nginx id -g nginx)" /srv/twiiiins-studio/socket
sudo ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
~~~

4. 신뢰할 수 있는 OCI 콘솔에서 공개 호스트 키를 확인합니다. Windows의 `studio/run/known_hosts`에 `twiiiins.com ssh-ed25519 공개키본문` 한 줄을 ASCII로 저장하고 `ssh-keygen -lf .\studio\run\known_hosts` 결과와 대조합니다. 호스트 키 확인을 끄지 않습니다. Windows 설정에서 `STUDIO_SSH_ENABLED=true`로 바꾸고 4절의 Check와 Run으로 터널을 먼저 확인합니다.
5. OCI의 HTTP 80 경로가 두 호스트의 `/.well-known/acme-challenge/`를 기존 Certbot 웹루트로 처리하는지 확인합니다. 운영 사이트 인증서와 분리된 인증서를 발급합니다. 실제 전체 인증서 경로를 확인한 뒤 검토한 설정 파일을 활성화합니다. 아래 명령에서 마지막 파일 경로는 OCI에 복사한 파일 위치에 맞춥니다.

~~~bash
docker compose run --rm --entrypoint certbot certbot certonly --webroot -w /var/www/certbot \
  --cert-name studio.twiiiins.com -d studio.twiiiins.com -d preview-studio.twiiiins.com
sudo install -m 0644 ./oci.conf /srv/twiiiins-studio/nginx/oci.conf
docker compose exec -T nginx nginx -t && docker compose exec -T nginx nginx -s reload
~~~

검사에 실패하면 새 설정을 `*.conf` 밖으로 이동하고 재검사합니다. 복구할 때도 같은 방법으로 Studio 설정만 해제하고 Nginx를 reload합니다. 운영 사이트, 인증서 갱신, 두 호스트의 로그인 전 접근 거부와 로그인 후 화면을 확인합니다. 집 서버가 중지되면 Studio 경로만 일시적으로 502를 반환합니다.

## 4. Windows 시작과 점검

~~~powershell
powershell -NoProfile -File .\studio\manage-access.ps1 Check
powershell -NoProfile -File .\studio\manage-access.ps1 Run
~~~

다른 터미널에서 `Status`로 내부 상태를 확인합니다. 외부 브라우저에서 관리자 로그인, 미리보기, 채팅, 로그아웃을 확인합니다. 수동 실행을 종료하고 자동 시작이 필요하면 [작업 관리](README.md#Windows-작업-관리)의 Install과 Start를 사용합니다. 예약 작업 실행 계정은 설치·인증한 사용자와 같아야 합니다. 재부팅 후 외부 접속과 터널 재연결도 확인합니다.

## 5. GitHub 검토 요청

기본값은 `STUDIO_PR_ENABLED=false`입니다. 켜기 전에 **main 보호 규칙에 required 검사와 승인자 1명 이상을 설정**하고 승인 가능한 다른 개발자 계정을 확보합니다. GitHub CLI와 Git HTTPS 자격 증명은 전용 계정으로 설정하고 이 저장소의 코드 및 PR 쓰기, 검사·Actions 읽기에 한정합니다. `gh auth status`와 `git remote get-url origin`을 확인합니다. `STUDIO_GIT_PUSH_ENABLED=false`는 그대로 유지합니다.

활성화 후 미리보기에서 공개 PR을 명시적으로 승인하면 서버가 최종 파일만 단일 커밋으로 만들고 aistudio에 전송합니다. 검토 브랜치는 main 기준이며 develop은 개발자용으로 보존합니다. 채팅·체크포인트 이력은 보내지 않습니다. GitHub에서 검토 후 병합해야 기존 운영 배포가 시작됩니다. Studio에서 **검토 및 배포 상태 확인**을 누르면 해당 병합 커밋의 배포 워크플로 성공 여부를 확인합니다. 배포 실패는 개발자가 대응하고 동일한 커밋의 재실행 결과를 확인합니다.

브랜치 삭제 없이 다음 작업으로 이어가려면 GitHub의 일반 merge commit을 사용합니다. squash 병합이나 미병합 종료 후에는 개발자가 해당 PR의 원격 aistudio 브랜치에 다른 변경이 없는지 확인하고 GitHub에서 정리합니다. Studio는 강제 푸시하지 않습니다. 닫힌 PR은 상태 확인 후 취소하여 원래 파일로 복구합니다. 운영 버전이 달라졌거나 검토 요청의 커밋이 바뀌면 자동 진행을 중지합니다.
