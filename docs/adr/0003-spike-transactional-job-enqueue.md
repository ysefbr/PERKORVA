# ADR 0003 — Spike: transactional job enqueue with pg-boss

- Status: accepted
- Date: 2026-12-02
- Plan references: §18.6 ("Phase 1 spike"), D-12, §28 P1

## Question

Can pg-boss write a job through the **caller's** transaction connection, so a rolled-back business transaction never emits a job? If not, the plan's fallback is an `outbox_jobs` table plus a relay.

## Findings (pg-boss 10.4.2, PostgreSQL 17)

- `send(name, data, { db })` accepts a per-call executor (`ConnectionOptions.db: { executeSql(text, values) }`).
- Adapter `txExecutor(tx)` in `apps/api/src/core/jobs/boss.ts` routes the insert through the Kysely transaction (`CompiledQuery.raw`).
- `apps/api/test/db/jobs-transactional.test.ts` (runs as `lp_app`):
  - job sent inside a **rolled-back** transaction → **0** rows in `pgboss.job`;
  - job sent inside a **committed** transaction → exactly **1** row;
  - direct send with `migrate: false` against the migrator-installed schema → works.
- Queue creation attaches partitions to `pgboss.job`, which is owned by `lp_owner`. Queues are therefore created by the **migrator** from the job registry (`QUEUES`). Application processes run `migrate: false` and get DML/EXECUTE grants on the `pgboss` schema.

## Decision

Use pg-boss transactional send. **No outbox table.** Every job in the §18.6 registry must be added to `QUEUES` so the migrator creates it before deployment.

## Consequences

- Adding a job type = add it to `QUEUES` (and the registry contract) + a handler; the next pre-deploy migration creates the queue.
- Re-run this test when upgrading pg-boss major versions.
