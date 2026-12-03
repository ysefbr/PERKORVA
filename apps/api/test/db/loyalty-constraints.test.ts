import { randomUUID } from 'node:crypto';
import { sql, type Kysely, type Transaction } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '../../src/core/db/pool.js';
import type { Database } from '../../src/core/db/schema.js';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { call, idemKey, tenantApp, trialBusiness, uniquePhone, type TestApp } from './helpers.js';
import { TEST_DB } from './env.js';

/**
 * §26.13 database constraint tests (plan §9.7 V1–V15, R1–R9, T1; §9.8 visits and ledger). Raw inserts
 * as lp_app inside a tenant context; each case runs in its own transaction, flushes the deferred
 * (commit-time) triggers with SET CONSTRAINTS ALL IMMEDIATE, and is rolled back.
 */
let t: TestApp;
let db: Kysely<Database>;
let platform: DbHandle;
const A = { tenantId: '', membershipId: '', branchId: '', customerId: '', programId: '', serviceId: '', service2Id: '', archivedServiceId: '', versionId: '', visitId: '' };
let foreignServiceId = '';
let foreignCustomerId = '';

const ROLLBACK = new Error('rollback');
type Failure = { code?: string; constraint?: string };

async function attempt(tenantId: string, fn: (tx: Transaction<Database>) => Promise<unknown>): Promise<Failure> {
  try {
    await db.transaction().execute(async (tx) => {
      await sql`select set_config('app.tenant_id', ${tenantId}, true), set_config('app.actor_type', 'user', true)`.execute(tx);
      await fn(tx);
      await sql`set constraints all immediate`.execute(tx);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e === ROLLBACK) return {};
    const err = e as { code?: string; constraint?: string };
    return { ...(err.code ? { code: err.code } : {}), ...(err.constraint ? { constraint: err.constraint } : {}) };
  }
  return {};
}

type VersionRow = Parameters<ReturnType<Transaction<Database>['insertInto']>['values']>[0] & Record<string, unknown>;

/** A valid per_visit / custom version; cases override fields. */
const version = (over: Record<string, unknown> = {}): VersionRow =>
  ({
    id: randomUUID(),
    tenant_id: A.tenantId,
    program_id: A.programId,
    version_no: 100 + Math.floor(Math.random() * 1_000_000),
    earning_model: 'per_visit',
    points_per_visit: 1,
    all_services_eligible: true,
    required_points: 10,
    unit_label_singular: 'visit',
    unit_label_plural: 'visits',
    reward_type: 'custom',
    reward_name: 'Reward',
    created_by_membership_id: A.membershipId,
    ...over,
  }) as VersionRow;

const insertVersion = (tx: Transaction<Database>, row: VersionRow, services: { service_id: string; points?: number | null }[] = []) =>
  (async () => {
    await tx.insertInto('loyalty_program_versions').values(row as never).execute();
    for (const s of services) {
      await tx
        .insertInto('loyalty_program_version_services')
        .values({ tenant_id: row.tenant_id as string, program_version_id: row.id as string, service_id: s.service_id, points: s.points ?? null })
        .execute();
    }
  })();

const okCase = (f: Failure) => expect(f).toEqual({});
const check = (f: Failure, constraint?: string) => {
  expect(f.code).toBe('23514');
  if (constraint) expect(f.constraint).toBe(constraint);
};

beforeAll(async () => {
  t = tenantApp();
  db = t.handle.db;
  platform = createDb(TEST_DB.platform, { max: 2 });
  const { u, slug, tenantId } = await trialBusiness(t);
  A.tenantId = tenantId;
  const mk = async (name: string) => (await call(t.app, 'post', `/api/v1/t/${slug}/services`, u).send({ name, priceType: 'fixed', priceMinor: 10000 })).body.service.id as string;
  A.serviceId = await mk('Cut');
  A.service2Id = await mk('Beard');
  A.archivedServiceId = await mk('Old');
  await call(t.app, 'patch', `/api/v1/t/${slug}/services/${A.archivedServiceId}`, u).send({ status: 'archived' });
  const c = await call(t.app, 'post', `/api/v1/t/${slug}/customers`, u)
    .set('Idempotency-Key', idemKey())
    .send({ firstName: 'Ali', phone: uniquePhone(), marketingConsent: { granted: false } });
  A.customerId = c.body.customer.id;

  const other = await trialBusiness(t);
  foreignServiceId = (await call(t.app, 'post', `/api/v1/t/${other.slug}/services`, other.u).send({ name: 'Foreign', priceType: 'free' })).body.service.id;
  foreignCustomerId = (
    await call(t.app, 'post', `/api/v1/t/${other.slug}/customers`, other.u)
      .set('Idempotency-Key', idemKey())
      .send({ firstName: 'Bob', phone: uniquePhone(), marketingConsent: { granted: false } })
  ).body.customer.id;

  await withTenantTx(db, { tenantId, userId: null, actorType: 'system' }, async (tx) => {
    A.membershipId = (await tx.selectFrom('tenant_memberships').select('id').where('tenant_id', '=', tenantId).executeTakeFirstOrThrow()).id;
    A.branchId = (await tx.selectFrom('branches').select('id').where('tenant_id', '=', tenantId).executeTakeFirstOrThrow()).id;
    // The draft program exists from tenant creation (P6); fall back for safety.
    const existing = await tx.selectFrom('loyalty_programs').select('id').where('tenant_id', '=', tenantId).executeTakeFirst();
    A.programId = existing?.id ?? randomUUID();
    if (!existing) await tx.insertInto('loyalty_programs').values({ id: A.programId, tenant_id: tenantId }).execute();
    const v = version({ version_no: 1 });
    A.versionId = v.id as string;
    await insertVersion(tx, v);
    A.visitId = randomUUID();
    await tx
      .insertInto('visits')
      .values({ id: A.visitId, tenant_id: tenantId, customer_id: A.customerId, branch_id: A.branchId, recorded_by_membership_id: A.membershipId, points: 0, source: 'qr_scan', occurred_at: new Date() })
      .execute();
  });
});

afterAll(async () => {
  await platform.close();
  await t.handle.close();
});

describe('§9.7 earning-model fields (V1–V15)', () => {
  const eligible = () => [{ service_id: A.serviceId }];
  it('V1 per_visit with eligibility rows (points NULL) commits', async () => {
    okCase(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ all_services_eligible: false }), eligible())));
  });
  it('V2 per_visit + amount_unit_minor', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ amount_unit_minor: 1000 }))), 'version_earning_fields');
  });
  it('V3 per_visit + max_points_per_visit', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ max_points_per_visit: 5 }))), 'version_earning_fields');
  });
  it('V4 per_visit without points_per_visit', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ points_per_visit: null }))), 'version_earning_fields');
  });
  const perService = (over: Record<string, unknown> = {}) => version({ earning_model: 'per_service', points_per_visit: null, all_services_eligible: false, ...over });
  it('V5 per_service with points on every row commits', async () => {
    okCase(await attempt(A.tenantId, (tx) => insertVersion(tx, perService(), [{ service_id: A.serviceId, points: 2 }, { service_id: A.service2Id, points: 1 }])));
  });
  it('V6 per_service + points_per_visit', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, perService({ points_per_visit: 1 }), [{ service_id: A.serviceId, points: 2 }])), 'version_earning_fields');
  });
  it('V7 per_service + all_services_eligible', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, perService({ all_services_eligible: true }))), 'version_earning_fields');
  });
  it('V8 per_service row with points NULL → trigger 23514', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, perService(), [{ service_id: A.serviceId, points: null }])));
  });
  it('V9 per_visit row with points → trigger 23514', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ all_services_eligible: false }), [{ service_id: A.serviceId, points: 3 }])));
  });
  const perAmount = (over: Record<string, unknown> = {}) =>
    version({ earning_model: 'per_amount', points_per_visit: null, amount_unit_minor: 1000, points_per_amount_unit: 1, max_points_per_visit: 100, required_points: 200, ...over });
  it('V10 per_amount with unit, per-unit and cap commits', async () => {
    okCase(await attempt(A.tenantId, (tx) => insertVersion(tx, perAmount({ amount_review_threshold_minor: 500000 }))));
  });
  it('V11 per_amount without max_points_per_visit', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, perAmount({ max_points_per_visit: null }))), 'version_earning_fields');
  });
  it('V12 per_amount + points_per_visit', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, perAmount({ points_per_visit: 1 }))), 'version_earning_fields');
  });
  it('V13 cap above required_points × 10', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, perAmount({ max_points_per_visit: 2001 }))), 'version_cap_bound');
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, perService({ required_points: 5, max_points_per_visit: 51 }), [{ service_id: A.serviceId, points: 1 }])), 'version_cap_bound');
  });
  it('V14 no rows and all_services_eligible=false → fails at commit', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ all_services_eligible: false }))));
  });
  it('V15 all_services_eligible plus a service row → trigger 23514', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, version(), [{ service_id: A.serviceId }])));
  });
});

describe('§9.7 reward-type fields (R1–R9)', () => {
  it('R1–R4 each reward type with exactly its field commits', async () => {
    okCase(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ reward_type: 'free_service', reward_service_id: A.serviceId }))));
    okCase(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ reward_type: 'discount_percent', reward_discount_bp: 2000 }))));
    okCase(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ reward_type: 'discount_amount', reward_amount_minor: 20000 }))));
    okCase(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ reward_type: 'custom' }))));
  });
  it('R5 free_service + reward_discount_bp', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ reward_type: 'free_service', reward_service_id: A.serviceId, reward_discount_bp: 100 }))), 'version_reward_fields');
  });
  it('R6 discount_percent + reward_amount_minor', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ reward_type: 'discount_percent', reward_discount_bp: 100, reward_amount_minor: 1 }))), 'version_reward_fields');
  });
  it('R7 custom + reward_service_id', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ reward_type: 'custom', reward_service_id: A.serviceId }))), 'version_reward_fields');
  });
  it('R8 free_service pointing at an archived service → fails at commit', async () => {
    check(await attempt(A.tenantId, (tx) => insertVersion(tx, version({ reward_type: 'free_service', reward_service_id: A.archivedServiceId }))));
  });
  it('R9 free_service pointing at another tenant’s service → foreign_key_violation', async () => {
    const f = await attempt(A.tenantId, (tx) => insertVersion(tx, version({ reward_type: 'free_service', reward_service_id: foreignServiceId })));
    expect(f.code).toBe('23503');
  });
  it('eligibility row for another tenant’s service → foreign_key_violation', async () => {
    const f = await attempt(A.tenantId, (tx) => insertVersion(tx, version({ all_services_eligible: false }), [{ service_id: foreignServiceId }]));
    expect(f.code).toBe('23503');
  });
});

describe('T1 the same matrix on category_loyalty_templates (lp_platform)', () => {
  async function template(over: Record<string, unknown>): Promise<Failure> {
    const client = new pg.Client({ connectionString: TEST_DB.platform });
    await client.connect();
    try {
      await client.query('begin');
      const cat = await client.query<{ id: string }>(`select id from business_categories where code = 'barbershop'`);
      const row: Record<string, unknown> = {
        category_id: cat.rows[0]!.id,
        code: `t_${randomUUID().slice(0, 8)}`,
        name: JSON.stringify({ fr: 'T', ar: 'T', en: 'T' }),
        earning_model: 'per_visit',
        points_per_visit: 1,
        required_points: 10,
        reward_type: 'custom',
        reward_name: JSON.stringify({ fr: 'R', ar: 'R', en: 'R' }),
        ...over,
      };
      const cols = Object.keys(row);
      await client.query(`insert into category_loyalty_templates (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')})`, Object.values(row));
      return {};
    } catch (e) {
      const err = e as { code?: string; constraint?: string };
      return { ...(err.code ? { code: err.code } : {}), ...(err.constraint ? { constraint: err.constraint } : {}) };
    } finally {
      await client.query('rollback').catch(() => undefined);
      await client.end();
    }
  }
  it('valid templates of each model insert', async () => {
    okCase(await template({}));
    okCase(await template({ earning_model: 'per_service', points_per_visit: null, max_points_per_visit: 20 }));
    okCase(await template({ earning_model: 'per_amount', points_per_visit: null, amount_unit_minor: 1000, points_per_amount_unit: 1, max_points_per_visit: 100 }));
  });
  it('foreign model fields, missing required fields and the cap bound are rejected', async () => {
    check(await template({ amount_unit_minor: 1000 }), 'template_earning_fields');
    check(await template({ max_points_per_visit: 5 }), 'template_earning_fields');
    check(await template({ points_per_visit: null }), 'template_earning_fields');
    check(await template({ earning_model: 'per_amount', points_per_visit: null, amount_unit_minor: 1000, points_per_amount_unit: 1 }), 'template_earning_fields');
    check(await template({ earning_model: 'per_amount', points_per_visit: 1, amount_unit_minor: 1000, points_per_amount_unit: 1, max_points_per_visit: 10 }), 'template_earning_fields');
    check(await template({ earning_model: 'per_amount', points_per_visit: null, amount_unit_minor: 1000, points_per_amount_unit: 1, max_points_per_visit: 101 }), 'template_cap_bound');
  });
  it('reward fields of another type are rejected', async () => {
    check(await template({ reward_type: 'free_service', reward_discount_bp: 100 }), 'template_reward_fields');
    check(await template({ reward_type: 'discount_percent', reward_discount_bp: 100, reward_amount_minor: 1 }), 'template_reward_fields');
    const svc = (await platform.db.selectFrom('category_service_templates').select('id').limit(1).executeTakeFirstOrThrow()).id;
    check(await template({ reward_type: 'custom', reward_service_template_id: svc }), 'template_reward_fields');
  });
});

describe('§9.8 visit amount provenance', () => {
  const visit = (over: Record<string, unknown>) =>
    ({
      id: randomUUID(),
      tenant_id: A.tenantId,
      customer_id: A.customerId,
      branch_id: A.branchId,
      recorded_by_membership_id: A.membershipId,
      points: 0,
      source: 'qr_scan',
      occurred_at: new Date(),
      currency: 'TND',
      ...over,
    }) as never;
  const ins = (over: Record<string, unknown>) => attempt(A.tenantId, (tx) => tx.insertInto('visits').values(visit(over)).execute());

  it('valid provenance combinations commit', async () => {
    okCase(await ins({ eligible_amount_minor: 10000, suggested_eligible_amount_minor: 10000, amount_source: 'suggested' }));
    okCase(await ins({ eligible_amount_minor: 10000, amount_source: 'entered_no_suggestion' }));
    okCase(await ins({ eligible_amount_minor: 8000, suggested_eligible_amount_minor: 10000, amount_source: 'override', amount_override_reason: 'discount given' }));
  });
  it('suggested with a different amount', async () => {
    check(await ins({ eligible_amount_minor: 9000, suggested_eligible_amount_minor: 10000, amount_source: 'suggested' }));
  });
  it('override without a reason', async () => {
    check(await ins({ eligible_amount_minor: 9000, suggested_eligible_amount_minor: 10000, amount_source: 'override' }));
  });
  it('a reason with suggested', async () => {
    check(await ins({ eligible_amount_minor: 10000, suggested_eligible_amount_minor: 10000, amount_source: 'suggested', amount_override_reason: 'not allowed' }));
  });
  it('eligible amount above the total', async () => {
    check(await ins({ amount_minor: 5000, eligible_amount_minor: 10000, amount_source: 'entered_no_suggestion' }));
  });
  it('review flags without pending, and accepted without a reviewer', async () => {
    check(await ins({ review_flags: ['capped'] }));
    check(await ins({ review_flags: ['capped'], review_status: 'accepted' }));
  });
  it('a visit for another tenant’s customer → foreign_key_violation (§26.4 #5)', async () => {
    expect((await ins({ customer_id: foreignCustomerId })).code).toBe('23503');
  });
});

describe('§9.8 visit immutability (I14)', () => {
  it('lp_app cannot update visit facts (column grant)', async () => {
    const f = await attempt(A.tenantId, (tx) => sql`update visits set eligible_amount_minor = 1 where id = ${A.visitId}`.execute(tx));
    expect(f.code).toBe('42501');
  });
  it('a role with the grant is stopped by the trigger (0A000)', async () => {
    const owner = new pg.Client({ connectionString: TEST_DB.owner });
    await owner.connect();
    try {
      await owner.query('begin');
      // The owner is subject to FORCE RLS; lift it inside this rolled-back transaction only.
      await owner.query('alter table visits no force row level security');
      await expect(owner.query('update visits set points = 5 where id = $1', [A.visitId])).rejects.toMatchObject({ code: '0A000' });
    } finally {
      await owner.query('rollback').catch(() => undefined);
      await owner.end();
    }
  });
  it('void and review columns stay updatable', async () => {
    okCase(await attempt(A.tenantId, (tx) => sql`update visits set review_note = 'ok' where id = ${A.visitId}`.execute(tx)));
  });
});

describe('§9.8 ledger partial refunds', () => {
  const withCycle = (entry: Record<string, unknown>) =>
    attempt(A.tenantId, async (tx) => {
      const cycleId = randomUUID();
      await tx
        .insertInto('loyalty_cycles')
        .values({ id: cycleId, tenant_id: A.tenantId, customer_id: A.customerId, program_id: A.programId, program_version_id: A.versionId, sequence_no: 1, required_points: 10, started_at: new Date() })
        .execute();
      await tx
        .insertInto('loyalty_ledger_entries')
        .values({
          id: randomUUID(),
          tenant_id: A.tenantId,
          customer_id: A.customerId,
          program_id: A.programId,
          cycle_id: cycleId,
          entry_type: 'manual_adjustment',
          adjustment_group_id: randomUUID(),
          reason: 'customer returned an item',
          actor_type: 'user',
          actor_membership_id: A.membershipId,
          effective_at: new Date(),
          ...entry,
        } as never)
        .execute();
    });
  it('partial_refund without related_visit_id or refund amount', async () => {
    check(await withCycle({ points: -1, adjustment_kind: 'partial_refund', refund_amount_minor: 1000 }));
    check(await withCycle({ points: -1, adjustment_kind: 'partial_refund', related_visit_id: A.visitId }));
  });
  it('partial_refund with positive points', async () => {
    check(await withCycle({ points: 1, adjustment_kind: 'partial_refund', related_visit_id: A.visitId, refund_amount_minor: 1000 }));
  });
  it('refund_amount_minor on another kind', async () => {
    check(await withCycle({ points: 1, adjustment_kind: 'goodwill', refund_amount_minor: 1000 }));
  });
  it('an unbalanced cycle fails at commit (I1)', async () => {
    check(await withCycle({ points: 1, adjustment_kind: 'goodwill' }));
  });
});

describe('RLS catalog (§26.4 #1, §26.13)', () => {
  it('every table with tenant_id has RLS enabled and forced with a tenant_isolation policy', async () => {
    const { rows } = await sql<{ table: string; rls: boolean; force: boolean; policy: boolean }>`
      select c.relname as table, c.relrowsecurity as rls, c.relforcerowsecurity as force,
             exists (select 1 from pg_policies p where p.tablename = c.relname and p.policyname = 'tenant_isolation') as policy
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and exists (select 1 from information_schema.columns k where k.table_schema = 'public' and k.table_name = c.relname and k.column_name = 'tenant_id')
        and c.relname not in ('trial_grants', 'payment_events', 'rls_probe')`.execute(platform.db);
    // trial_grants keys abuse hashes across tenants (P3, identity-scoped); payment_events is global
    // (G in §5.5: raw webhooks stored BEFORE tenant resolution); rls_probe is a test fixture.
    expect(rows.length).toBeGreaterThan(20);
    expect(rows.filter((r) => !r.rls || !r.force || !r.policy)).toEqual([]);
  });
  it('lp_platform cannot write loyalty tables; lp_app cannot delete them', async () => {
    const loyalty = ['loyalty_programs', 'loyalty_program_versions', 'loyalty_program_version_services', 'loyalty_recalculations', 'loyalty_cycles', 'visits', 'visit_services', 'loyalty_ledger_entries', 'rewards'];
    for (const table of loyalty) {
      const { rows } = await sql<{ select: boolean; pw: boolean; del: boolean }>`
        select has_table_privilege('lp_platform', ${table}, 'SELECT') as select,
               has_table_privilege('lp_platform', ${table}, 'INSERT, UPDATE, DELETE') as pw,
               has_table_privilege('lp_app', ${table}, 'DELETE') as del`.execute(platform.db);
      expect({ table, ...rows[0] }).toEqual({ table, select: true, pw: false, del: false });
    }
  });
  it('visits: lp_app may update only the void and review columns', async () => {
    const { rows } = await sql<{ column_name: string }>`
      select attname as column_name from pg_attribute
      where attrelid = 'public.visits'::regclass and attnum > 0 and not attisdropped
        and has_column_privilege('lp_app', 'public.visits', attname, 'UPDATE')
      order by attname`.execute(platform.db);
    expect(rows.map((r) => r.column_name)).toEqual(
      ['review_note', 'review_status', 'reviewed_at', 'reviewed_by_membership_id', 'status', 'updated_at', 'void_effect', 'void_reason', 'voided_at', 'voided_by_membership_id'],
    );
  });
});
