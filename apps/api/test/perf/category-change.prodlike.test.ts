import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { uuidv7 } from '../../src/core/ids.js';
import { call, idemKey, signedInUser, tenantApp, type TestApp } from '../db/helpers.js';
import { loyaltyBusiness, perVisit, visit, type Biz } from '../db/loyalty-helpers.js';
import { seedIdsFor, seedLargeTenant } from './seed.js';

/**
 * §26.16 on production-like data (§28 P13, §29): a car wash with 50,000 customers, ≈275,000 visits,
 * ledger, cycles and rewards, 40 services carrying an attribute value and a 10-person roster. Preview
 * accuracy, stale-preview protection, non-destruction (row hashes of every protected table), hidden
 * attributes, reversal, history and audit, permissions — with the preview and confirm timed.
 */
const CUSTOMERS = Number(process.env.PERF_CUSTOMERS ?? 50_000);
const SERVICES = 40;
const CLASSES = ['compact', 'sedan', 'suv', 'van'];
let t: TestApp;
let b: Biz;
const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });

/** Tables a category change must leave byte-identical (§26.16 "non-destruction"). */
const PROTECTED = [
  'services',
  'service_attribute_values',
  'staff_members',
  'service_staff',
  'branches',
  'customers',
  'loyalty_programs',
  'loyalty_program_versions',
  'loyalty_cycles',
  'visits',
  'visit_services',
  'loyalty_ledger_entries',
  'rewards',
] as const;

async function fingerprint(tenantId: string) {
  return withTenantTx(
    t.handle.db,
    sys(tenantId),
    async (tx) => {
      const out: Record<string, { rows: number; hash: string | null }> = {};
      for (const table of PROTECTED) {
        const { rows } = await sql<{ n: number; h: string | null }>`
          select count(*)::int as n, md5(string_agg(h, '' order by h)) as h from (select md5(r::text) as h from ${sql.table(table)} r) x`.execute(tx);
        out[table] = { rows: rows[0]!.n, hash: rows[0]!.h };
      }
      return out;
    },
    { statementTimeout: '60s' },
  );
}

const timed = async <T>(fn: () => Promise<T>): Promise<[T, number]> => {
  const s = performance.now();
  const r = await fn();
  return [r, Math.round(performance.now() - s)];
};
const preview = (to: string) => call(t.app, 'get', `/api/v1/t/${b.slug}/category-change/preview?to=${to}&locale=en`, b.u);
const confirm = (body: object) => call(t.app, 'post', `/api/v1/t/${b.slug}/category`, b.u).set('Idempotency-Key', idemKey()).send(body);

beforeAll(async () => {
  t = tenantApp({ poolMax: 6 });
  b = await loyaltyBusiness(t, { plan: 'business', category: 'car_wash_detailing', services: [{ name: 'Service', priceType: 'fixed', priceMinor: 20000 }], rules: perVisit() });
  const serviceIds: string[] = [];
  for (let i = 0; i < SERVICES; i++) {
    const res = await call(t.app, 'post', `/api/v1/t/${b.slug}/services`, b.u).send({ name: `Wash ${i + 1}`, priceType: 'fixed', priceMinor: 10000 + i * 500, attributes: { vehicle_class: CLASSES[i % 4] } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    serviceIds.push(res.body.service.id);
  }
  for (let i = 0; i < 10; i++) {
    const res = await call(t.app, 'post', `/api/v1/t/${b.slug}/staff-members`, b.u).send({ displayName: `Washer ${i + 1}`, serviceIds: serviceIds.slice(i * 4, i * 4 + 4) });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  }
  const started = Date.now();
  const counts = await seedLargeTenant(CUSTOMERS, await seedIdsFor(t, b));
  console.log(`seeded ${JSON.stringify(counts)} in ${Math.round((Date.now() - started) / 1000)} s`);
});
afterAll(() => t.handle.close());

describe('§26.16 category change on production-like data', () => {
  it('preview accuracy, stale preview, non-destruction, hidden attributes, reversal, history and audit', async () => {
    const before = await fingerprint(b.tenantId);
    expect(before.customers!.rows).toBe(CUSTOMERS);
    expect(before.visits!.rows).toBeGreaterThan(CUSTOMERS * 5);
    expect(before.service_attribute_values!.rows).toBe(SERVICES);

    // Preview accuracy against the data.
    const [p, previewMs] = await timed(() => preview('barbershop'));
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    expect(p.body).toMatchObject({
      from: { code: 'car_wash_detailing' },
      to: { code: 'barbershop' },
      services: { count: SERVICES + 1, unchanged: true },
      attributesHidden: [{ key: 'vehicle_class', serviceCount: SERVICES }],
      attributesMissing: [],
      capabilities: { lost: ['service_attributes'], blocking: [] },
      loyalty: { unchanged: true },
    });

    // Stale preview: a new attribute value after the preview.
    await call(t.app, 'post', `/api/v1/t/${b.slug}/services`, b.u).send({ name: 'Late wax', priceType: 'free', attributes: { vehicle_class: 'van' } }).expect(201);
    const stale = await confirm({ categoryCode: 'barbershop', previewHash: p.body.previewHash });
    expect(stale.body.code).toBe('CATEGORY_PREVIEW_STALE');
    expect((await call(t.app, 'get', `/api/v1/t/${b.slug}`, b.u)).body.category.code).toBe('car_wash_detailing');

    const baseline = await fingerprint(b.tenantId);
    const [p2] = await timed(() => preview('barbershop'));
    expect(p2.body.attributesHidden).toEqual([expect.objectContaining({ key: 'vehicle_class', serviceCount: SERVICES + 1 })]);

    // Permissions: a manager cannot; the owner without recent re-auth cannot.
    const manager = await signedInUser(t);
    await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.insertInto('tenant_memberships').values({ id: uuidv7(), tenant_id: b.tenantId, user_id: manager.userId, role: 'manager' }).execute());
    expect((await call(t.app, 'post', `/api/v1/t/${b.slug}/category`, manager).set('Idempotency-Key', idemKey()).send({ categoryCode: 'barbershop', previewHash: p2.body.previewHash })).status).toBe(403);

    const [done, confirmMs] = await timed(() => confirm({ categoryCode: 'barbershop', previewHash: p2.body.previewHash, reason: 'Moving to grooming' }));
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(await fingerprint(b.tenantId)).toEqual(baseline);

    // Hidden values: absent from editors, present read-only.
    const list = await call(t.app, 'get', `/api/v1/t/${b.slug}/services?locale=en`, b.u);
    const withHidden = list.body.items.filter((s: { previousCategoryAttributes?: unknown[] }) => s.previousCategoryAttributes?.length);
    expect(withHidden).toHaveLength(SERVICES + 1);
    expect(list.body.items.every((s: { attributes: object }) => Object.keys(s.attributes).length === 0)).toBe(true);

    // The counter keeps working: a visit for a seeded customer.
    const customerId = await withTenantTx(t.handle.db, sys(b.tenantId), async (tx) => (await tx.selectFrom('customers').select('id').where('tenant_id', '=', b.tenantId).orderBy('created_at').limit(1).executeTakeFirstOrThrow()).id);
    expect((await visit(t, b, customerId)).status).toBe(201);
    const afterVisit = await fingerprint(b.tenantId);

    // History and audit.
    const history = await call(t.app, 'get', `/api/v1/t/${b.slug}/category-change/history?locale=en`, b.u);
    expect(history.body.items[0]).toMatchObject({ reason: 'Moving to grooming', actorType: 'user' });
    const rows = await withTenantTx(t.handle.db, sys(b.tenantId), async (tx) => ({
      audit: await tx.selectFrom('audit_logs').select('metadata').where('action', '=', 'tenant.category_changed').execute(),
      history: await tx.selectFrom('tenant_category_history').select(['preview_hash', 'impact']).execute(),
    }));
    expect(rows.audit[0]!.metadata).toMatchObject({ from: 'car_wash_detailing', to: 'barbershop' });
    expect(rows.history[0]!.preview_hash.toString('hex')).toBe(p2.body.previewHash);

    // Reversal: the hidden values are active again; nothing else changed.
    const [back, backPreviewMs] = await timed(() => preview('car_wash_detailing'));
    expect(back.body.attributesRestored).toEqual([expect.objectContaining({ key: 'vehicle_class', serviceCount: SERVICES + 1 })]);
    const [reverted, revertMs] = await timed(() => confirm({ categoryCode: 'car_wash_detailing', previewHash: back.body.previewHash }));
    expect(reverted.status).toBe(200);
    const restored = await call(t.app, 'get', `/api/v1/t/${b.slug}/services`, b.u);
    expect(restored.body.items.filter((s: { attributes: { vehicle_class?: string } }) => s.attributes.vehicle_class).length).toBe(SERVICES + 1);
    expect(await fingerprint(b.tenantId)).toEqual(afterVisit);

    console.table({ previewMs, confirmMs, backPreviewMs, revertMs });
    for (const ms of [previewMs, confirmMs, backPreviewMs, revertMs]) expect(ms).toBeLessThan(5_000);
  });
});
