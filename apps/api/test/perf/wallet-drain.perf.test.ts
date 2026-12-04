import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { createBoss, workEach } from '../../src/core/jobs/boss.js';
import { runPassJob, tenantChanged } from '../../src/modules/wallet/index.js';
import { TEST_DB } from '../db/env.js';
import { tenantApp, type TestApp } from '../db/helpers.js';
import { loyaltyBusiness, perVisit, type Biz } from '../db/loyalty-helpers.js';

/**
 * §26.10 "the wallet queue drains 10,000 updates in < 10 minutes with fakes". A branding-style tenant
 * change on 10,000 Apple passes goes through the real pipeline: `tenantChanged` (batches of 500, spread at
 * 50 syncs per second as §18.10 requires) → pg-boss `wallet.apple.sync` consumed exactly as worker.ts does
 * → `runPassJob` with the fake provider. Measured until every pass is delivered.
 */
const PASSES = Number(process.env.PERF_PASSES ?? 10_000);
const SUPER = TEST_DB.admin.replace(/\/[^/]+$/, `/${TEST_DB.name}`);
let t: TestApp;
let b: Biz;
let boss: ReturnType<typeof createBoss>;

beforeAll(async () => {
  t = tenantApp({ poolMax: 6 });
  b = await loyaltyBusiness(t, { plan: 'business', rules: perVisit() });
  const c = new pg.Client({ connectionString: SUPER });
  await c.connect();
  try {
    // Dedicated superuser fixture connection (closed below): bulk customers and active Apple passes.
    // eslint-disable-next-line no-restricted-syntax
    await c.query('set session_replication_role = replica');
    const ids = Array.from({ length: PASSES }, () => randomUUID());
    await c.query(
      `insert into customers (id, tenant_id, member_code, first_name, status, source)
       select u.id, $1,
              (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', ((u.n / (32 ^ k)::bigint) % 32)::int + 1, 1), '' order by k desc) from generate_series(0, 7) k),
              'Wallet ' || u.n, 'active', 'staff'
       from unnest($2::uuid[]) with ordinality as u(id, n)`,
      [b.tenantId, ids],
    );
    await c.query(
      `insert into wallet_passes (id, tenant_id, customer_id, provider, serial_number, auth_token_hash, auth_key_version, content_version, delivered_version, content_hash)
       select gen_random_uuid(), $1, u.id, 'apple', gen_random_uuid()::text, $3::bytea, 1, 1, 1, $3::bytea from unnest($2::uuid[]) as u(id)`,
      [b.tenantId, ids, randomBytes(32)],
    );
  } finally {
    await c.end();
  }
  boss = createBoss(TEST_DB.app, { migrate: false, supervise: false, schedule: false });
  await boss.start();
});
afterAll(async () => {
  await boss?.stop({ graceful: false, wait: true });
  await t.handle.close();
});

describe(`wallet queue drains ${PASSES} updates in < 10 minutes (fakes)`, () => {
  it('tenant change → syncs → all delivered', async () => {
    const started = Date.now();
    const r = await tenantChanged(t.wallet, { tenantId: b.tenantId });
    expect(r.changed).toBe(PASSES);
    const fanOutMs = Date.now() - started;
    // Same consumer as worker.ts: one pg-boss worker on wallet.apple.sync with its WORK_OPTIONS.
    await workEach<{ tenantId: string; passId: string }>(boss, 'wallet.apple.sync', (job) =>
      runPassJob(t.wallet, job.data, { trigger: 'wallet.apple.sync', final: job.retryCount >= job.retryLimit }),
    );
    let delivered = 0;
    while (delivered < PASSES && Date.now() - started < 11 * 60_000) {
      await new Promise((res) => setTimeout(res, 5_000));
      // RLS: the count runs in the tenant's context (without it lp_app sees no rows at all).
      delivered = await withTenantTx(t.handle.db, { tenantId: b.tenantId, userId: null, actorType: 'system' }, async (tx) => {
        const { rows } = await sql<{ n: number }>`select count(*)::int as n from wallet_passes where tenant_id = ${b.tenantId} and delivered_version = content_version`.execute(tx);
        return rows[0]!.n;
      });
    }
    const totalMs = Date.now() - started;
    console.table({ passes: PASSES, fanOutSeconds: Math.round(fanOutMs / 1000), drainSeconds: Math.round(totalMs / 1000), delivered });
    expect(delivered).toBe(PASSES);
    expect(totalMs).toBeLessThan(10 * 60_000);
  });
});
