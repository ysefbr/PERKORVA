import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { TEST_DB } from '../db/env.js';
import { call, tenantApp, type TestApp } from '../db/helpers.js';
import { loyaltyBusiness, perVisit, type Biz } from '../db/loyalty-helpers.js';

/**
 * §17 / §28 P12: analytics p95 < 500 ms on a seeded 50,000-customer tenant. The tenant is created through
 * the API; its history (customers, ~275k visits with lines, ledger entries, cycles, rewards, overrides and
 * pending reviews over 400 days) is bulk-inserted as the superuser with triggers off (fixture only).
 * Every endpoint is then called through HTTP (session, tenant resolution, RLS) and timed.
 */
const CUSTOMERS = Number(process.env.PERF_CUSTOMERS ?? 50_000);
const RUNS = 25;
const SUPER = TEST_DB.admin.replace(/\/[^/]+$/, `/${TEST_DB.name}`);
let t: TestApp;
let b: Biz;

async function seed(ids: { tenant: string; branch: string; service: string; program: string; version: string; member: string }) {
  const c = new pg.Client({ connectionString: SUPER });
  await c.connect();
  try {
    // Dedicated superuser fixture connection (closed below; never the app pool): bulk load with triggers off.
    // eslint-disable-next-line no-restricted-syntax
    await c.query('set session_replication_role = replica');
    // eslint-disable-next-line no-restricted-syntax
    await c.query('set statement_timeout = 0');
    const p = [ids.tenant, ids.branch, ids.service, ids.program, ids.version, ids.member];
    // Customers: member codes from the 32-symbol alphabet, unique per tenant.
    await c.query(
      `insert into customers (id, tenant_id, member_code, first_name, status, source, created_at)
       select gen_random_uuid(), $1,
              (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', ((i / (32 ^ k)::bigint) % 32)::int + 1, 1), '' order by k desc) from generate_series(0, 7) k),
              'Customer ' || i, 'active', 'staff', now() - random() * interval '420 days'
       from generate_series(1, ${CUSTOMERS}) i`,
      [ids.tenant],
    );
    // One active cycle per customer; a completed earlier cycle (with its reward) for 40% of them.
    await c.query(
      `insert into loyalty_cycles (id, tenant_id, customer_id, program_id, program_version_id, sequence_no, required_points, earned_points, status, started_at, completed_at)
       select gen_random_uuid(), $1, id, $2, $3, 1, 8, 8, 'completed', created_at, created_at + interval '60 days'
       from customers where tenant_id = $1 and random() < 0.4`,
      [ids.tenant, ids.program, ids.version],
    );
    await c.query(
      `insert into loyalty_cycles (id, tenant_id, customer_id, program_id, program_version_id, sequence_no, required_points, earned_points, status, started_at)
       select gen_random_uuid(), cu.tenant_id, cu.id, $2, $3, case when exists (select 1 from loyalty_cycles x where x.customer_id = cu.id) then 2 else 1 end, 8, 0, 'active', cu.created_at
       from customers cu where cu.tenant_id = $1`,
      [ids.tenant, ids.program, ids.version],
    );
    await c.query(
      `insert into rewards (id, tenant_id, customer_id, program_id, cycle_id, program_version_id, reward_type, name, status, issued_at, expires_at,
                            redeemed_at, redeemed_by_membership_id, redeemed_branch_id, redeemed_value_minor, expired_at)
       select gen_random_uuid(), y.tenant_id, y.customer_id, y.program_id, y.id, y.program_version_id, 'custom', 'Free service', s,
              y.completed_at, y.completed_at + interval '60 days',
              case when s = 'redeemed' then y.completed_at + interval '5 days' end, case when s = 'redeemed' then $2::uuid end,
              case when s = 'redeemed' then $3::uuid end, case when s = 'redeemed' then 20000 end,
              case when s = 'expired' then y.completed_at + interval '60 days' end
       from (select cy.*, case when random() < 0.5 then 'redeemed' when random() < 0.5 then 'expired' else 'available' end as s
             from loyalty_cycles cy where cy.tenant_id = $1 and cy.status = 'completed') y`,
      [ids.tenant, ids.member, ids.branch],
    );
    // Visits: 1–10 per customer over 400 days; amounts; 5% overrides (up, pending review) and 3% down.
    await c.query(
      `insert into visits (id, tenant_id, customer_id, branch_id, recorded_by_membership_id, program_id, program_version_id, points, source, occurred_at,
                           currency, amount_minor, eligible_amount_minor, suggested_eligible_amount_minor, amount_source, amount_override_reason, review_flags, review_status)
       select gen_random_uuid(), $1, cu.id, $2, $6, $4, $5, 1, 'qr_scan', now() - x.age * interval '400 days',
              'TND', e.eligible, e.eligible, 20000,
              case when x.r < 0.08 then 'override' else 'suggested' end,
              case when x.r < 0.08 then 'changed at the counter' end,
              case when x.r < 0.05 then '{amount_increased}'::text[] else '{}' end,
              case when x.r < 0.05 then 'pending' else 'not_required' end
       from customers cu
       cross join lateral generate_series(1, 1 + abs(hashtext(cu.id::text)) % 10) g -- 1–10 per customer (avg 5.5)
       cross join lateral (select random() as r, random() as age) x
       cross join lateral (select case when x.r < 0.05 then 25000 when x.r < 0.08 then 15000 else 20000 end as eligible) e
       where cu.tenant_id = $1 and $3::uuid is not null`,
      p,
    );
    await c.query(
      `insert into visit_services (tenant_id, visit_id, service_id, quantity, unit_price_minor, eligible, points)
       select tenant_id, id, $2, 1, 20000, true, 1 from visits where tenant_id = $1`,
      [ids.tenant, ids.service],
    );
    await c.query(
      `insert into loyalty_ledger_entries (id, tenant_id, customer_id, program_id, cycle_id, entry_type, points, visit_id, actor_type, actor_membership_id, effective_at)
       select gen_random_uuid(), v.tenant_id, v.customer_id, v.program_id, cy.id, 'visit_earn', 1, v.id, 'user', v.recorded_by_membership_id, v.occurred_at
       from visits v join loyalty_cycles cy on cy.tenant_id = v.tenant_id and cy.customer_id = v.customer_id and cy.status = 'active'
       where v.tenant_id = $1`,
      [ids.tenant],
    );
    await c.query(`update customers cu set last_visit_at = (select max(occurred_at) from visits v where v.tenant_id = cu.tenant_id and v.customer_id = cu.id) where tenant_id = $1`, [ids.tenant]);
    for (const table of ['customers', 'visits', 'visit_services', 'loyalty_ledger_entries', 'loyalty_cycles', 'rewards']) await c.query(`vacuum analyze ${table}`); // steady state, as autovacuum leaves it
    const { rows } = await c.query(`select (select count(*) from customers where tenant_id = $1) as customers, (select count(*) from visits where tenant_id = $1) as visits,
                                           (select count(*) from rewards where tenant_id = $1) as rewards`, [ids.tenant]);
    return rows[0] as { customers: string; visits: string; rewards: string };
  } finally {
    await c.end();
  }
}

beforeAll(async () => {
  t = tenantApp({ poolMax: 6 });
  b = await loyaltyBusiness(t, { plan: 'business', services: [{ name: 'Service', priceType: 'fixed', priceMinor: 20000 }], rules: perVisit() });
  const sys = { tenantId: b.tenantId, userId: null, actorType: 'system' as const };
  const ids = await withTenantTx(t.handle.db, sys, async (tx) => {
    const p = await tx.selectFrom('loyalty_programs').select(['id', 'current_version_id']).where('tenant_id', '=', b.tenantId).executeTakeFirstOrThrow();
    const m = await tx.selectFrom('tenant_memberships').select('id').where('tenant_id', '=', b.tenantId).executeTakeFirstOrThrow();
    return { tenant: b.tenantId, branch: b.branchId, service: Object.values(b.services)[0]!, program: p.id, version: p.current_version_id!, member: m.id };
  });
  const started = Date.now();
  const counts = await seed(ids);
  console.log(`seeded ${JSON.stringify(counts)} in ${Math.round((Date.now() - started) / 1000)} s`);
});
afterAll(() => t.handle.close());

const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1]!;

describe('analytics p95 < 500 ms on a 50,000-customer tenant (§17)', () => {
  const year = `from=${new Date(Date.now() - 365 * 86_400_000).toISOString()}&to=${new Date().toISOString()}`;
  const endpoints = [
    '/analytics/overview',
    '/analytics/visits?granularity=day',
    `/analytics/visits?granularity=month&${year}`,
    '/analytics/customers',
    '/analytics/rewards',
    `/analytics/rewards?${year}`,
    '/analytics/staff',
    '/analytics/spend',
    `/analytics/spend?${year}`,
    '/analytics/reviews',
    `/analytics/write-offs?month=${new Date().toISOString().slice(0, 7)}`,
  ];
  it('every endpoint', async () => {
    const results: Record<string, number> = {};
    for (const path of endpoints) {
      const first = await call(t.app, 'get', `/api/v1/t/${b.slug}${path}`, b.u);
      expect(first.status, `${path} ${JSON.stringify(first.body)}`).toBe(200);
      const times: number[] = [];
      for (let i = 0; i < RUNS; i++) {
        const s = performance.now();
        await call(t.app, 'get', `/api/v1/t/${b.slug}${path}`, b.u);
        times.push(performance.now() - s);
      }
      results[path.split('?')[0] + (path.includes('from=') ? ' (365 d)' : path.includes('granularity=day') ? ' (30 d)' : '')] = Math.round(p95(times));
    }
    console.table(results);
    for (const [path, ms] of Object.entries(results)) expect(ms, path).toBeLessThan(500);
  });
});
