# Deadlock investigation

Deadlocks should be about zero (plan §27.4): every multi-row write follows the lock hierarchy
(plan §10: tenant → customer → … → credentials) and conflicting transactions are retried
(`503 TRANSIENT_CONFLICT`, `Retry-After: 1`). A `deadlocks` alert means a code path takes locks in another
order, or a manual statement did.

## Steps

1. **Find the statements.** PostgreSQL logs every deadlock with both processes' statements
   (`deadlock detected … Process A waits for … blocked by process B`). Search the database log around
   the alert time. Note the tables and the `application_name` (`lp-api`, `lp-worker`, `lp-admin-api`, `lp-jobs`).
2. **Match them to code:** the statements are Kysely queries; search the table and column names in
   `apps/api/src/modules`. Check which locks each transaction took first (`for update`, `for no key update`,
   inserts into rows with foreign keys).
3. **Correlate with requests:** API log lines with `status: 503` (`TRANSIENT_CONFLICT`) at that time,
   and their `path`. A deadlock retried successfully is invisible to users; repeated ones are not.
4. **Contain:** if one job causes it (e.g. a backfill), pause that queue's work (stop the worker replica
   or disable the cron) until fixed.
5. **Fix and prove:** add the scenario to `test/db/loyalty-concurrency.test.ts` (parallel connections
   released by a barrier, assert zero `40P01`), fix the lock order, ship.
6. **Admin and migrations:** never run manual `update` statements on loyalty tables in production; use the
   admin screens (they lock in hierarchy order) or a reviewed migration.
