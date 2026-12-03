import pg from 'pg';
import { expect } from 'vitest';
import { clock } from '../../src/core/db/clock.js';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { uuidv7 } from '../../src/core/ids.js';
import { reconcileCustomer } from '../../src/modules/loyalty/index.js';
import { TEST_DB } from './env.js';
import { call, idemKey, signedInUser, trialBusiness, uniquePhone, type TestApp } from './helpers.js';

/** Shared fixtures for the Phase 6 loyalty tests. */
export type Session = { cookie: string; csrf: string; userId?: string };
export interface Biz {
  slug: string;
  tenantId: string;
  u: Session & { userId: string };
  branchId: string;
  services: Record<string, string>;
}

const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });

export interface ServiceSpec {
  name: string;
  priceType?: 'fixed' | 'from' | 'variable' | 'free';
  priceMinor?: number;
}

/** A trial business with services; `rules` (built from the service ids) is saved and activated. */
export async function loyaltyBusiness(
  t: TestApp,
  opts: { plan?: string; category?: string; services?: ServiceSpec[]; rules?: (s: Record<string, string>) => Record<string, unknown>; activate?: boolean } = {},
): Promise<Biz> {
  const a = await trialBusiness(t, opts.plan ?? 'pro', opts.category ? { categoryCode: opts.category } : {});
  const services: Record<string, string> = {};
  for (const s of opts.services ?? [{ name: 'Cut', priceType: 'fixed', priceMinor: 20000 }]) {
    const res = await call(t.app, 'post', `/api/v1/t/${a.slug}/services`, a.u).send({ name: s.name, priceType: s.priceType ?? 'fixed', ...(s.priceMinor !== undefined ? { priceMinor: s.priceMinor } : {}) });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    services[s.name] = res.body.service.id;
  }
  const branchId = await withTenantTx(t.handle.db, sys(a.tenantId), async (tx) => (await tx.selectFrom('branches').select('id').where('tenant_id', '=', a.tenantId).executeTakeFirstOrThrow()).id);
  const biz: Biz = { slug: a.slug, tenantId: a.tenantId, u: a.u, branchId, services };
  if (opts.rules) {
    const put = await call(t.app, 'put', `/api/v1/t/${a.slug}/loyalty/program`, a.u).send(opts.rules(services));
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    if (opts.activate !== false) {
      const act = await call(t.app, 'post', `/api/v1/t/${a.slug}/loyalty/program/activate`, a.u);
      expect(act.status, JSON.stringify(act.body)).toBe(200);
    }
  }
  return biz;
}

export const perVisit = (over: Record<string, unknown> = {}) => () => ({
  earningModel: 'per_visit',
  pointsPerVisit: 1,
  requiredPoints: 8,
  unitLabelSingular: 'wash',
  unitLabelPlural: 'washes',
  allServicesEligible: true,
  eligibleServices: [],
  reward: { type: 'custom', name: 'Free wash' },
  rewardValidityDays: 60,
  minMinutesBetweenVisits: 0,
  ...over,
});

export const perAmount = (over: Record<string, unknown> = {}) => () => ({
  earningModel: 'per_amount',
  amountUnitMinor: 1000,
  pointsPerAmountUnit: 1,
  maxPointsPerVisit: 400,
  requiredPoints: 200,
  unitLabelSingular: 'point',
  unitLabelPlural: 'points',
  allServicesEligible: true,
  eligibleServices: [],
  reward: { type: 'discount_amount', amountMinor: 20000, name: '20 TND off' },
  rewardValidityDays: 120,
  minMinutesBetweenVisits: 0,
  ...over,
});

export async function addCustomer(t: TestApp, b: { slug: string; u: Session }, firstName = 'Lina'): Promise<string> {
  const res = await call(t.app, 'post', `/api/v1/t/${b.slug}/customers`, b.u).set('Idempotency-Key', idemKey()).send({ firstName, phone: uniquePhone(), marketingConsent: { granted: false } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.customer.id;
}

export function visit(t: TestApp, b: Biz, customerId: string, body: Record<string, unknown> = {}, opts: { key?: string; as?: Session } = {}) {
  const lines = body.lines ?? [{ serviceId: Object.values(b.services)[0]!, quantity: 1 }];
  return call(t.app, 'post', `/api/v1/t/${b.slug}/visits`, opts.as ?? b.u)
    .set('Idempotency-Key', opts.key ?? idemKey())
    .send({ customerId, branchId: b.branchId, source: 'qr_scan', ...body, lines });
}

export const post = (t: TestApp, b: Biz, path: string, body: Record<string, unknown> = {}, as?: Session) =>
  call(t.app, 'post', `/api/v1/t/${b.slug}${path}`, as ?? b.u).set('Idempotency-Key', idemKey()).send(body);

export async function addMember(t: TestApp, tenantId: string, role: 'manager' | 'staff') {
  const u = await signedInUser(t);
  const membershipId = uuidv7();
  await withTenantTx(t.handle.db, sys(tenantId), (tx) => tx.insertInto('tenant_memberships').values({ id: membershipId, tenant_id: tenantId, user_id: u.userId, role }).execute());
  return { ...u, membershipId };
}

/** Business clock for cooldowns and expiry (plan §3.5); call `clockReset` after each test. */
let base = Date.now();
export function clockAt(minutesFromStart: number) {
  clock.setOverride(new Date(base + minutesFromStart * 60_000));
}
export function clockReset() {
  clock.setOverride(null);
  base = Date.now();
}

/** I1–I13 over the database rows of one customer (the reconciliation check). */
export async function invariants(t: TestApp, tenantId: string, customerId: string) {
  return withTenantTx(t.handle.db, sys(tenantId), (tx) => reconcileCustomer(tx, tenantId, customerId));
}

export async function progressOf(t: TestApp, b: Biz, customerId: string) {
  const res = await call(t.app, 'get', `/api/v1/t/${b.slug}/customers/${customerId}/loyalty`, b.u);
  expect(res.status).toBe(200);
  return res.body as { progress: { earnedPoints: number; requiredPoints: number } | null; rewards: { id: string; cycleId: string; status: string; issuedAt: string; text: string }[]; cycles: { id: string; sequenceNo: number; status: string; earnedPoints: number }[] };
}

/** Platform flag `loyalty.per_amount.enabled` (§28 P6 gate). */
export async function setPerAmountFlag(on: boolean) {
  const c = new pg.Client({ connectionString: TEST_DB.platform });
  await c.connect();
  await c.query(`update platform_settings set value = $1::jsonb where key = 'loyalty.per_amount.enabled'`, [JSON.stringify(on)]);
  await c.end();
}
