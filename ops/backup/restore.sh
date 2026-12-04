#!/bin/sh
# Restore a dump into a NEW scratch database and verify it (plan §26.11, runbook
# docs/runbooks/restore-drill.md). Never point this at production: it creates and drops databases.
#
#   $1                    the dump (<stamp>.dump or <stamp>.dump.age)
#   RESTORE_ADMIN_URL     superuser URL of the SCRATCH server, database "postgres"; db/roles.sql must
#                         have been applied there (the dump keeps object owners)
#   RESTORE_DB            scratch database name (default lp_restore_check); dropped first if present
#   BACKUP_AGE_IDENTITY   path of the age identity file, for .age dumps
#   RESTORE_MANIFEST      the <stamp>.manifest.json written with the dump (default: next to $1)
#   RESTORE_CHECK_CMD     how to run the check (default: npm run -s restore-check -w @lp/api)
#
# Prints the restore time and the restore-check report; exits non-zero when anything fails.
set -eu

DUMP=${1:?usage: restore.sh <dump>}
: "${RESTORE_ADMIN_URL:?RESTORE_ADMIN_URL is required}"
DB=${RESTORE_DB:-lp_restore_check}
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
case "$DB" in *[!a-z0-9_]*) echo "restore: invalid database name" >&2; exit 2 ;; esac

TARGET_URL=$(printf '%s' "$RESTORE_ADMIN_URL" | sed "s#/postgres\(?\|\$\)#/$DB\1#")
if [ "$TARGET_URL" = "$RESTORE_ADMIN_URL" ]; then echo "restore: RESTORE_ADMIN_URL must end in /postgres" >&2; exit 2; fi

started=$(date +%s)
psql "$RESTORE_ADMIN_URL" -X -q -v ON_ERROR_STOP=1 -c "drop database if exists $DB" -c "create database $DB owner lp_owner"
psql "$TARGET_URL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/db/database-privileges.sql"

case "$DUMP" in
  *.age)
    : "${BACKUP_AGE_IDENTITY:?BACKUP_AGE_IDENTITY is required for .age dumps}"
    age --decrypt --identity "$BACKUP_AGE_IDENTITY" "$DUMP" | pg_restore --dbname="$TARGET_URL" --exit-on-error --no-password ;;
  *)
    pg_restore --dbname="$TARGET_URL" --exit-on-error --no-password "$DUMP" ;;
esac
restored=$(date +%s)
echo "{\"restore\":\"ok\",\"database\":\"$DB\",\"seconds\":$(( restored - started ))}"

MANIFEST=${RESTORE_MANIFEST:-$(printf '%s' "$DUMP" | sed 's/\.dump\(\.age\)\{0,1\}$/.manifest.json/')}
if [ -f "$MANIFEST" ]; then MANIFEST="$(cd "$(dirname "$MANIFEST")" && pwd)/$(basename "$MANIFEST")"; else MANIFEST=""; fi
cd "$ROOT"
RESTORE_CHECK_URL="$TARGET_URL" RESTORE_MANIFEST="$MANIFEST" sh -c "${RESTORE_CHECK_CMD:-npm run -s restore-check -w @lp/api}"
echo "{\"restore_check\":\"ok\",\"total_seconds\":$(( $(date +%s) - started ))}"
