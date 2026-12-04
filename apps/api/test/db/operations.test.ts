import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { sql } from 'kysely';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '../../src/core/db/pool.js';
import { createBoss, workEach } from '../../src/core/jobs/boss.js';
import { createAlerts } from '../../src/core/observability/alerts.js';
import { collectOpsSignals, evaluateOpsSignals } from '../../src/core/observability/ops-monitor.js';
import { TEST_DB } from './env.js';
import { tenantApp } from './helpers.js';
import { addCustomer, loyaltyBusiness, perVisit, visit } from './loyalty-helpers.js';
import { dirname, join } from 'node:path';
import { MIGRATIONS_DIR } from '../../src/migrate/run.js';
import { manifestSql, readCounts, runRestoreChecks } from '../../src/ops/restore-check.js';

/** §27.4: the worker's ops monitor reads its signals as lp_app (no platform credentials). */
let app: DbHandle;
let owner: pg.Client;
let boss: ReturnType<typeof createBoss>;

beforeAll(async () => {
  app = createDb(TEST_DB.app, { max: 2 });
  owner = new pg.Client({ connectionString: TEST_DB.owner });
  await owner.connect();
  boss = createBoss(TEST_DB.app, { migrate: false, supervise: false, schedule: false });
  await boss.start();
});
afterAll(async () => {
  await owner.query(`delete from wallet_provider_health where provider = 'apple'`);
  await boss.stop({ graceful: false });
  await owner.end();
  await app.close();
});

describe('ops monitor signals (as lp_app)', () => {
  it('reads queue lag, dead letters, deadlocks, certificates and unmatched payments', async () => {
    const baseline = await collectOpsSignals(app.db);
    // A job due ten minutes ago that nobody consumed (no heartbeat worker in tests).
    await boss.send('system.heartbeat', { marker: 'lag' }, { startAfter: new Date(Date.now() - 600_000) });
    // A job that failed for good in the last hour (fixture: state set directly).
    const failedId = await boss.send('system.heartbeat', { marker: 'failed' });
    await owner.query(`update pgboss.job set state = 'failed', completed_on = now() where id = $1`, [failedId]);
    await app.db
      .insertInto('wallet_provider_health')
      .values({ provider: 'apple', status: 'ok', certificate_expires_at: new Date(Date.now() + 10 * 86_400_000) })
      .onConflict((oc) => oc.column('provider').doUpdateSet({ certificate_expires_at: new Date(Date.now() + 10 * 86_400_000) }))
      .execute();
    await sql`insert into payment_events (id, provider, dedupe_key, http_method, headers, verification)
              values (${randomUUID()}, 'fake', ${randomUUID()}, 'POST', '{}'::jsonb, 'unmatched')`.execute(app.db);

    const s = await collectOpsSignals(app.db);
    const hb = s.queueLag.find((q) => q.queue === 'system.heartbeat');
    expect(hb?.lagSeconds).toBeGreaterThanOrEqual(590);
    expect(s.lastHour.deadLetters).toBe(baseline.lastHour.deadLetters + 1);
    expect(s.deadlocksTotal).toBeGreaterThanOrEqual(0);
    expect(s.certificates).toContainEqual({ provider: 'apple', daysLeft: 9 });
    expect(s.unmatchedPayments24h).toBe(baseline.unmatchedPayments24h + 1);

    const lines: { alert?: string }[] = [];
    const alerts = createAlerts(pino({}, { write: (l: string) => void lines.push(JSON.parse(l)) }));
    const raised = evaluateOpsSignals(alerts, s, s.deadlocksTotal);
    expect(raised).toEqual(expect.arrayContaining(['queue_lag', 'certificate_expiring', 'payment_unmatched']));
    await owner.query(`delete from pgboss.job where name = 'system.heartbeat' and data->>'marker' in ('lag', 'failed')`);
  });
});

describe('restore check (§26.11)', () => {
  const dir = MIGRATIONS_DIR;
  beforeAll(async () => {
    // Some real loyalty state: a business, a customer and one visit (an active cycle with 1 point).
    const t = tenantApp();
    const b = await loyaltyBusiness(t, { rules: perVisit() });
    const c = await addCustomer(t, b);
    expect((await visit(t, b, c)).status).toBe(201);
    await t.handle.close();
  });
  const manifest = manifestSql(join(dirname(dir), '..', 'ops', 'backup'));
  const superUrl = TEST_DB.admin.replace(/\/[^/]+$/, `/${TEST_DB.name}`);

  it('passes on an intact database and compares counts with the manifest', async () => {
    const c = new pg.Client({ connectionString: superUrl });
    await c.connect();
    try {
      const counts = await readCounts(c, manifest);
      const r = await runRestoreChecks(c, { migrationsDir: dir, manifestSql: manifest, manifest: counts });
      expect(r.checks.filter((x) => !x.ok)).toEqual([]);
      expect(r.checks.map((x) => x.name)).toEqual(['migrations', 'row_counts', 'invariants_i1_i4', 'rls_catalog']);
      expect((r.checks[3]!.detail as { tables: number }).tables).toBeGreaterThan(30);
    } finally {
      await c.end();
    }
  });

  it('fails each check when the copy is damaged (inside a rolled-back transaction)', async () => {
    const c = new pg.Client({ connectionString: superUrl });
    await c.connect();
    try {
      await c.query('begin');
      const counts = await readCounts(c, manifest);
      await c.query(`delete from kysely_migration where name = (select max(name) from kysely_migration)`);
      await c.query('alter table customers no force row level security');
      // I1/I4: a cycle whose counter no longer matches its ledger (the deferred check would fire at commit).
      await c.query(`update loyalty_cycles set earned_points = earned_points + 1 where id = (select id from loyalty_cycles where status = 'active' and earned_points + 1 < required_points limit 1)`);
      const r = await runRestoreChecks(c, { migrationsDir: dir, manifestSql: manifest, manifest: { ...counts, customers: counts.customers! + 1 } });
      expect(r.ok).toBe(false);
      expect(Object.fromEntries(r.checks.map((x) => [x.name, x.ok]))).toEqual({ migrations: false, row_counts: false, invariants_i1_i4: false, rls_catalog: false });
      expect(r.checks[2]!.detail).toMatchObject({ i1: 1 });
      expect(r.checks[3]!.detail).toMatchObject({ failing: ['customers'] });
    } finally {
      await c.query('rollback');
      await c.end();
    }
  });
});

describe('database restart resilience (P13 drill finding)', () => {
  it('survives the server terminating idle pool connections and reconnects on the next query', async () => {
    const lost: Error[] = [];
    const h = createDb(TEST_DB.app, { max: 2, applicationName: 'lp-resilience-probe', onIdleError: (e) => void lost.push(e) });
    try {
      await sql`select 1`.execute(h.db);
      const su = new pg.Client({ connectionString: TEST_DB.admin.replace(/\/[^/]+$/, `/${TEST_DB.name}`) });
      await su.connect();
      await su.query(`select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'lp-resilience-probe'`);
      await su.end();
      for (let i = 0; i < 50 && !lost.length; i++) await new Promise((r) => setTimeout(r, 20));
      expect(lost.length).toBeGreaterThan(0);
      const { rows } = await sql<{ one: number }>`select 1 as one`.execute(h.db);
      expect(rows[0]!.one).toBe(1);
    } finally {
      await h.close();
    }
  });
});

describe('workers (P13 throughput finding)', () => {
  it('a batch worker fails only the failing job; the others complete', async () => {
    // Distinct singleton keys: the queue's 'short' policy keeps one queued job per key.
    const ids = await Promise.all(['ok-1', 'boom', 'ok-2'].map((marker) => boss.send('notify.reward_unlocked', { tenantId: marker, rewardId: marker }, { singletonKey: marker })));
    expect(ids.every(Boolean)).toBe(true);
    const seen: string[] = [];
    await workEach<{ tenantId: string }>(boss, 'notify.reward_unlocked', async (job) => {
      seen.push(job.data.tenantId);
      if (job.data.tenantId === 'boom') throw new Error('provider exploded');
    });
    await expect.poll(async () => (await owner.query(`select count(*)::int as n from pgboss.job where id = any($1::uuid[]) and state <> 'created' and state <> 'active'`, [ids])).rows[0].n, { timeout: 15_000 }).toBe(3);
    const { rows } = await owner.query<{ data: { tenantId: string }; state: string }>(`select data, state from pgboss.job where id = any($1::uuid[]) order by data->>'tenantId'`, [ids]);
    expect(rows.map((r) => [r.data.tenantId, r.state])).toEqual([
      ['boom', 'retry'],
      ['ok-1', 'completed'],
      ['ok-2', 'completed'],
    ]);
    expect(seen.sort()).toEqual(['boom', 'ok-1', 'ok-2']);
    await boss.offWork('notify.reward_unlocked');
  });
});
