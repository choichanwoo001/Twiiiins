# TWIIIINS Booking HQ 운영·백업·복구 가이드

## 1. 배포 직후 초기 데이터 적재 (`seed-data.json`)
- `seed-data.json`은 비공개 개인정보를 포함하므로 **Git 저장소 및 공개 정적 경로(`frontend/public` 등)에 절대 커밋하지 않는다**.
- 배포 및 `scripts/migrate-booking.sql` 적용 완료 후 최상위 관리자(`SUPER_ADMIN`, `chanwoo`)로 `/team/booking/data`에 접속해 `JSON 전체 복원`으로 `seed-data.json`을 1회 적재한다.
- 적재 후 건수 확인 기준:
  - `days`: 211 (2027년 유효 기록, 빈 154일 제외)
  - `history`: 70 (`TWIIIINS` 58 / `Theatre` 12)
  - `wishes`: 26
  - `leads`: 16
  - `venues`: 13
  - `contacts`: 6
  - `windows`: 35
- `hist-015 Oberhofen`의 `needsReview: true` 및 `2027-05-23 Fulda U1` 메모는 그대로 유지해 팀이 직접 확인·수정한다.

## 2. 팀 계정 초기화 (최상위 관리자 전용)
1. 기존 운영 계정은 `scripts/migrate-booking.sql` 실행 시 `SUPER_ADMIN`으로 승격된다.
2. `/team/booking/data` → `팀 계정 관리` 탭에서 `dowon`(`ADMIN`), `linus`(`ADMIN`), `shaggy`(`BOOKING`) 계정을 생성하고 초기 비밀번호를 안전한 채널로 전달한다.

## 3. 비공개 경로·볼륨 격리 원칙
- Nginx (`aws/nginx/nginx.conf`): `/team/` 및 `/api/booking/`에 `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` 적용.
- `frontend/public/robots.txt`: `/team/`, `/api/booking/`, `/admin` 크롤링 차단.
- `docker-compose.yml`: `./private_backups:/app/private_backups`는 **`backend` 컨테이너에만** 마운트한다(`nginx`에 절대 마운트 금지).

## 4. OCI 일일 자동 MySQL 백업 (매일 04:00 KST / 19:00 UTC)

- `scripts/twiiiins-db-backup.sh`가 저장소에서 관리되며, `.github/workflows/deploy.yml` 배포 시 OCI 서버에 자동 배치 및 1회 DB·업로드 백업과 체크섬 검증이 수행된다.
- **일일 스케줄**: GitHub Actions [`.github/workflows/daily-db-backup.yml`](../.github/workflows/daily-db-backup.yml)이 매일 `04:00 KST` (`0 19 * * *` UTC)에 OCI 서버에서 백업 스크립트를 실행하며, 실패 시 GitHub 알림이 발송된다. (Actions 탭에서 `workflow_dispatch`로 수동 즉시 백업도 가능)
- **저장 경로** (`chmod 700`, 파일 `chmod 600`):
  - 일일 백업(14일 보존): `$HOME/twiiiins/backups/daily/twiiiins-YYYYMMDD-HHMMSS.sql.gz`
  - 월간 백업(매월 1일, 180일 보존): `$HOME/twiiiins/backups/monthly/twiiiins-YYYYMMDD-HHMMSS.sql.gz`
- **수동 실행 및 확인**:
  ```bash
  /bin/bash ~/twiiiins/Twiiiins/scripts/twiiiins-db-backup.sh
  ls -lh ~/twiiiins/backups/daily
  ```

## 5. 복구 리허설과 외부 사본

백업 시각이 같은 디렉터리의 `database.sql.gz`, `uploads/`, `manifest.json`이 한 세트다. DB 덤프 직후 업로드 파일을 복사하므로 두 저장소의 시점이 완전히 같지는 않다. 대량 파일 삭제·교체와 겹치지 않게 한다. 변경 없는 내용은 백업끼리만 하드 링크를 공유하므로 복구본은 별도 위치로 복사해서 사용한다. 원본 백업을 직접 수정하면 다른 날짜의 사본도 손상될 수 있다. 기존 SQL 단독 파일과 복원 전 비공개 JSON은 별개다.

```bash
cd ~/twiiiins/Twiiiins
daily="$HOME/twiiiins/backups/daily"
python3 scripts/backup_snapshot.py check "$daily"
# 검증할 실제 시각으로 바꾼다.
snapshot="$daily/twiiiins-YYYYMMDD-HHMMSS"
python3 scripts/backup_snapshot.py rehearse "$snapshot"
```

- Python 3.9 이상이 필요하다. check는 최신 세트가 30시간 이내인지와 SQL 압축·파일별 SHA-256을 검사한다. 매일 10시 30분 KST에도 독립적으로 확인한다. 배포 전 생성한 SQL 단독 파일에는 적용되지 않는다.
- rehearse는 네트워크·호스트 포트·호스트 볼륨이 없는 일회용 MySQL 8 컨테이너에 복원한다. 메모리가 충분한 격리 장비에서 12개 테이블의 건수와 감사·알림 최신 시각(UTC)을 덤프 전후 기준값과 비교한다. 덤프 도중 값이 바뀐 경우에는 자동으로 일치 여부를 판단할 수 없어 manifest.json의 before와 after를 보고 수동 확인한다. 이전 사본이 손상됐으면 해당 파일을 재사용하지 않고 새 전체 사본을 만든다. 필요하면 새 비공개 작업 디렉터리에서 `cp -a "$snapshot/uploads" ./uploads`로 복사하고 이미지와 PDF를 확인한다. 운영 DB에 직접 덮어쓰지 않는다.
- 정기적으로 별도 장비에서 관리하는 GPG 공개키만 가져와 지문을 대조한다. `python3 scripts/backup_snapshot.py export "$snapshot" "$FINGERPRINT" /비공개경로/backup.tar.gpg`로 암호화하고 외부 보관소에는 암호문만 옮긴다. 자동 전송은 없다. 개인키와 Google 토큰 암호화 키는 별도 보관한다. 격리 장비의 빈 비공개 디렉터리에서 `gpg --decrypt /비공개경로/backup.tar.gpg | tar -xf -` 후 해당 디렉터리로 rehearse를 반복한다.

## 6. 기존 OCI 배포 복구

- 기존 운영 인스턴스 갱신용이다. 정상 화면과 실행 중인 백엔드, 기존 설정이 없는 최초 설치에서는 전환 전에 멈춘다. OCI에는 Python 3.9 이상, flock, curl, Docker Compose v2의 `--wait` 지원이 필요하다.
- Actions는 배포를 직렬화한다. OCI의 별도 작업은 SSH 연결이 끊겨도 배포 검증을 마친다. Actions가 중단되면 서버의 비공개 `.incoming-<SHA>-<실행번호>-<시도>/deploy.log` 및 `.deploy-pending`을 확인한다. 배포 중 로그는 외부에 공유하지 않는다.
- 백엔드 정지 후 SQL 사본을 만든다. 마이그레이션·인증서·백업·공개 경로 검사·3분 감시가 실패하면 이전 프런트와 실행 이미지, 설정을 복구하고 공개 경로를 다시 검사한다. 성공 후에도 직전 릴리스는 유지한다. DB 자동 복원은 수행하지 않는다. 스키마가 이전 버전과 호환되지 않으면 신규 배포를 보류하고 SQL 사본으로 격리 복원을 먼저 검증한다.
- 강제 종료 또는 복구 실패로 `.deploy-pending`이 남으면 다음 배포는 복구부터 재시도한다. 현재 배포가 끝난 뒤 운영 앱 디렉터리에서 `flock -n .deploy.lock python3 scripts/deploy_release.py --recover`로 재시도할 수도 있다. 첫 적용 도중 스크립트 설치 전에 멈췄다면 해당 실행의 `.incoming-…/scripts/deploy_release.py`를 사용한다. 복구가 확인되기 전에는 표시 디렉터리를 지우지 않는다.
