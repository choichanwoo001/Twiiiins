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

## 4. OCI 일일 자동 MySQL 백업 (매일 04:00 KST)

### 디렉터리 권한 설정
```bash
sudo mkdir -p /var/backups/twiiiins/daily /var/backups/twiiiins/monthly
sudo chmod 700 /var/backups/twiiiins /var/backups/twiiiins/daily /var/backups/twiiiins/monthly
```

### 백업 스크립트 (`/usr/local/bin/twiiiins-db-backup.sh`, `chmod 700`)
```bash
#!/usr/bin/env bash
set -euo pipefail

BACKUP_ROOT="/var/backups/twiiiins"
STAMP="$(TZ=Asia/Seoul date +%Y%m%d-%H%M%S)"
DAY_OF_MONTH="$(TZ=Asia/Seoul date +%d)"
OUT_FILE="${BACKUP_ROOT}/daily/twiiiins-${STAMP}.sql.gz"

source /opt/twiiiins/.env

docker exec twiiiins-db mysqldump \
  --single-transaction \
  --routines \
  --triggers \
  --hex-blob \
  -u user -p"${DB_PASSWORD}" twiiiins \
  | gzip -9 > "${OUT_FILE}"

chmod 600 "${OUT_FILE}"

# 매월 1일은 월간 보관본으로 복사 (6개월 보존)
if [ "${DAY_OF_MONTH}" = "01" ]; then
  cp "${OUT_FILE}" "${BACKUP_ROOT}/monthly/twiiiins-${STAMP}.sql.gz"
  chmod 600 "${BACKUP_ROOT}/monthly/twiiiins-${STAMP}.sql.gz"
fi

# 보존 정책: 일일 14일, 월간 180일
find "${BACKUP_ROOT}/daily" -type f -name '*.sql.gz' -mtime +14 -delete
find "${BACKUP_ROOT}/monthly" -type f -name '*.sql.gz' -mtime +180 -delete
```

### Crontab 등록 (KST 04:00 = UTC 19:00)
```cron
CRON_TZ=Asia/Seoul
0 4 * * * /usr/local/bin/twiiiins-db-backup.sh >> /var/log/twiiiins-backup.log 2>&1
```

## 5. 복구 리허설 절차
1. 격리 테스트 DB에 최신 `.sql.gz` 복원:
   ```bash
   gunzip -c /var/backups/twiiiins/daily/twiiiins-YYYYMMDD-040000.sql.gz \
     | docker exec -i twiiiins-db-rehearsal mysql -u root -p"${REHEARSAL_PW}" twiiiins_rehearsal
   ```
2. `users`, `concerts`, `contacts`, `booking_days`, `booking_concerts`, `booking_tour_windows`, `booking_wishes`, `booking_festival_leads`, `booking_venues`, `booking_contacts`, `booking_audit_logs` 테이블 행 수와 최신 `occurred_at`을 확인한다.
3. 정기적으로 암호화된 오프사이트 사본을 별도 스토리지에 보관한다.
