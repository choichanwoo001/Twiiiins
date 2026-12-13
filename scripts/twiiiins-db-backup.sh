#!/usr/bin/env bash
set -euo pipefail
umask 077
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

APP_DIR="${TWIIIINS_APP_DIR:-$HOME/twiiiins/Twiiiins}"
BACKUP_ROOT="${TWIIIINS_BACKUP_ROOT:-$HOME/twiiiins/backups}"
STAMP="$(TZ=Asia/Seoul date +%Y%m%d-%H%M%S)"

OUT_FILE="${BACKUP_ROOT}/daily/twiiiins-${STAMP}.sql.gz"
TMP_FILE="${OUT_FILE}.tmp"

mkdir -p "${BACKUP_ROOT}/daily" "${BACKUP_ROOT}/monthly"
chmod 700 "${BACKUP_ROOT}" "${BACKUP_ROOT}/daily" "${BACKUP_ROOT}/monthly"

exec 9>"${BACKUP_ROOT}/.backup.lock"
flock -w 240 9
trap 'rm -f "${TMP_FILE}"' EXIT

cd "${APP_DIR}"
before="$(python3 scripts/backup_snapshot.py summary)"
docker compose exec -T --interactive=false db sh -c \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -u root --single-transaction --routines --triggers --hex-blob --no-tablespaces "$MYSQL_DATABASE"' \
  | gzip -9 > "${TMP_FILE}"

test -s "${TMP_FILE}"
gzip -t "${TMP_FILE}"
python3 scripts/backup_snapshot.py create "$BACKUP_ROOT" "twiiiins-$STAMP" "$TMP_FILE" "$APP_DIR/uploads" "$before"
echo "[twiiiins-db-backup] Database and upload snapshot verified"
