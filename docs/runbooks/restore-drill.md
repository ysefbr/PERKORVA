# Backups and restore drill

Targets (plan §26.11): **RPO ≤ 5 minutes with PITR** (24 hours with daily dumps only), **RTO ≤ 4 hours**.
Production needs a managed PostgreSQL with point-in-time recovery before paid launch (DEC-14, EXT-09).

## What runs automatically

| What | Where | Schedule |
| --- | --- | --- |
| Provider snapshots + PITR (WAL) | Managed PostgreSQL (EXT-09) | Continuous; retention per provider (≥ 7 days) |
| Logical dump `pg_dump -Fc`, encrypted with `age`, plus a row-count manifest | Railway cron service built from `ops/backup/Dockerfile`, command `sh /ops/backup.sh` | Daily 02:15 UTC |
| Upload to the private bucket: `daily/`, `weekly/` (Sundays), `monthly/` (1st) | Same job | Daily |
| Retention 7 daily / 4 weekly / 12 monthly | Bucket lifecycle rules per prefix (8, 35 and 370 days) | — |
| Restore of the latest dump into a scratch PostgreSQL + restore check | GitHub Actions `Restore drill` (`.github/workflows/restore-drill.yml`) | Monthly (2nd, 04:00 UTC) and on demand |

### Backup job configuration (secret store)

- `BACKUP_DATABASE_URL`: the production database as **`lp_backup`** (`db/roles.sql`: login, BYPASSRLS,
  `pg_read_all_data`; read-only). RLS is forced on tenant tables, so any other role would dump empty tables.
- `BACKUP_AGE_RECIPIENT`: the age **public** key. The private identity is kept offline by two people
  and as the GitHub secret `BACKUP_AGE_IDENTITY` for the monthly check only.
- `BACKUP_S3_URI=s3://<private-bucket>/db`, `S3_ENDPOINT`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`
  (write-only credentials for the backup prefix).

The job refuses to upload an unencrypted dump.

## Monthly automated check

The workflow restores the newest `daily/*.dump.age` into a fresh PostgreSQL 17 (with `db/roles.sql`),
then runs `npm run restore-check -w @lp/api`, which verifies:

1. **migrations**: every file in `db/migrations` is recorded as applied, nothing unknown;
2. **row counts**: every key table has at least the rows counted just before the dump (manifest);
3. **invariants I1–I4** (§11.5) over all loyalty cycles;
4. **RLS catalog**: every tenant table has RLS enabled and forced with a `tenant_isolation` policy.

A failure fails the workflow (GitHub notifies) and logs `ALERT restore_check_failed`.

## Quarterly manual drill (and before launch)

Record the start time, then:

1. **PITR restore** at the provider to a **new** instance at "now − 15 minutes" (never in place).
   Note the time until it accepts connections.
2. Apply `db/roles.sql` if the provider did not restore roles, then run the check against it:
   `RESTORE_CHECK_URL=<new instance, superuser or lp_backup> npm run restore-check -w @lp/api`.
3. **Dump restore** of last night's file on a scratch server:
   `RESTORE_ADMIN_URL=postgres://postgres:…@scratch:5432/postgres BACKUP_AGE_IDENTITY=./age.key sh ops/backup/restore.sh <stamp>.dump.age`
   (prints the restore time, then the check report).
4. Point a staging api at the restored copy and load one card and one dashboard.
5. Write the results in the table below and delete the scratch instances.

| Date | Kind | Data size | Restore time | Check | RPO observed | By |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-04 | Local rehearsal: dump of a 50,000-customer tenant (380 MB database, 42 MB dump), restored with `restore.sh` on Docker | 50,000 customers, 274,859 visits, 294,925 ledger entries | backup 17 s, restore 15 s, check 0.4 s | all 4 checks passed | n/a (no PITR locally) | engineering |

## Restoring production after a data incident

1. Stop the cause (rollback, pause the job). Decide the target time (just before the incident).
2. PITR to a **new** instance at that time. Run the restore check on it.
3. Compare the affected rows between production and the restored copy; write the reconciliation as a
   reviewed migration or admin action. Never overwrite production in place.
4. Only for a total loss: switch `DATABASE_URL_*` to the restored instance (all services), re-run
   `node apps/api/dist/src/migrate.js`, verify `/readyz`, then announce.
