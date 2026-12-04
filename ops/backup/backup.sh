#!/bin/sh
# Daily logical backup (plan §27.4, runbook docs/runbooks/restore-drill.md).
#
#   BACKUP_DATABASE_URL   application database as lp_backup (BYPASSRLS, read-only)       required
#   BACKUP_AGE_RECIPIENT  age public key; the dump is encrypted before it touches disk     required*
#   BACKUP_OUT_DIR        local working directory (default ./backups)
#   BACKUP_S3_URI         s3://bucket/prefix of the PRIVATE bucket (optional; needs the aws CLI
#                         and AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / S3_ENDPOINT)
#   BACKUP_ALLOW_PLAINTEXT=1  local drills only: write an unencrypted dump (*refused when
#                         BACKUP_S3_URI is set)
#
# Output: <stamp>.dump.age (pg_dump -Fc) and <stamp>.manifest.json (row counts of key tables, for the
# restore check). Upload layout: daily/ every day, weekly/ on Sundays, monthly/ on the 1st; bucket
# lifecycle rules keep 7 daily, 4 weekly and 12 monthly copies.
set -eu

: "${BACKUP_DATABASE_URL:?BACKUP_DATABASE_URL is required}"
HERE=$(cd "$(dirname "$0")" && pwd)
OUT_DIR=${BACKUP_OUT_DIR:-./backups}
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "$OUT_DIR"
umask 077

if [ -n "${BACKUP_S3_URI:-}" ] && [ -z "${BACKUP_AGE_RECIPIENT:-}" ]; then
  echo "backup: refusing to upload an unencrypted dump (set BACKUP_AGE_RECIPIENT)" >&2
  exit 2
fi

started=$(date +%s)
psql "$BACKUP_DATABASE_URL" -X -A -t -q -v ON_ERROR_STOP=1 -f "$HERE/manifest.sql" > "$OUT_DIR/$STAMP.manifest.json"

if [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then
  DUMP="$OUT_DIR/$STAMP.dump.age"
  pg_dump "$BACKUP_DATABASE_URL" --format=custom --no-password | age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" > "$DUMP"
elif [ "${BACKUP_ALLOW_PLAINTEXT:-}" = "1" ]; then
  DUMP="$OUT_DIR/$STAMP.dump"
  pg_dump "$BACKUP_DATABASE_URL" --format=custom --no-password --file="$DUMP"
else
  echo "backup: BACKUP_AGE_RECIPIENT is required (BACKUP_ALLOW_PLAINTEXT=1 only for local drills)" >&2
  exit 2
fi
size=$(wc -c < "$DUMP" | tr -d ' ')

if [ -n "${BACKUP_S3_URI:-}" ]; then
  s3() { aws s3 cp --only-show-errors ${S3_ENDPOINT:+--endpoint-url "$S3_ENDPOINT"} "$@"; }
  for f in "$DUMP" "$OUT_DIR/$STAMP.manifest.json"; do
    s3 "$f" "$BACKUP_S3_URI/daily/$(basename "$f")"
    [ "$(date -u +%u)" = "7" ] && s3 "$f" "$BACKUP_S3_URI/weekly/$(basename "$f")"
    [ "$(date -u +%d)" = "01" ] && s3 "$f" "$BACKUP_S3_URI/monthly/$(basename "$f")"
  done
  rm -f "$DUMP"
fi

printf '{"backup":"ok","stamp":"%s","bytes":%s,"seconds":%s,"uploaded":%s}\n' \
  "$STAMP" "$size" "$(( $(date +%s) - started ))" "$( [ -n "${BACKUP_S3_URI:-}" ] && echo true || echo false )"
