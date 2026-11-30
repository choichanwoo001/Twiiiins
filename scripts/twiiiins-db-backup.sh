#!/usr/bin/env bash
set -euo pipefail
umask 077
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

APP_DIR="${TWIIIINS_APP_DIR:-$HOME/twiiiins/Twiiiins}"
BACKUP_ROOT="${TWIIIINS_BACKUP_ROOT:-$HOME/twiiiins/backups}"
STAMP="$(TZ=Asia/Seoul date +%Y%m%d-%H%M%S)"
DAY_OF_MONTH="$(TZ=Asia/Seoul date +%d)"
OUT_FILE="${BACKUP_ROOT}/daily/twiiiins-${STAMP}.sql.gz"
TMP_FILE="${OUT_FILE}.tmp"

mkdir -p "${BACKUP_ROOT}/daily" "${BACKUP_ROOT}/monthly"
chmod 700 "${BACKUP_ROOT}" "${BACKUP_ROOT}/daily" "${BACKUP_ROOT}/monthly"

trap 'rm -f "${TMP_FILE}"' EXIT

cd "${APP_DIR}"
docker compose exec -T --interactive=false db sh -c \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -u root --single-transaction --routines --triggers --hex-blob --no-tablespaces "$MYSQL_DATABASE"' \
  | gzip -9 > "${TMP_FILE}"

test -s "${TMP_FILE}"
gzip -t "${TMP_FILE}"
mv "${TMP_FILE}" "${OUT_FILE}"
chmod 600 "${OUT_FILE}"

# 매월 1일 백업은 월간 보관본으로 복사 (180일 보존)
if [ "${DAY_OF_MONTH}" = "01" ]; then
  MONTHLY_FILE="${BACKUP_ROOT}/monthly/twiiiins-${STAMP}.sql.gz"
  cp "${OUT_FILE}" "${MONTHLY_FILE}"
  chmod 600 "${MONTHLY_FILE}"
fi

# 보존 정책: 일일 14일, 월간 180일
find "${BACKUP_ROOT}/daily" -type f -name '*.sql.gz' -mtime +14 -delete
find "${BACKUP_ROOT}/monthly" -type f -name '*.sql.gz' -mtime +180 -delete

echo "[twiiiins-db-backup] OK $(ls -lh "${OUT_FILE}" | awk '{print $5, $9}')"
