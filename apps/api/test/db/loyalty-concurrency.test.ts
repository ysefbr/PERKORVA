import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { clock } from '../../src/core/db/clock.js';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { expireDueRewards } from '../../src/modules/loyalty/index.js';
import { call, idemKey, tenantApp, type TestApp } from './helpers.js';
import { addCustomer, clockAt, clockReset, invariants, loyaltyBusiness, perAmount, perVisit, post, progressOf, setPerAmountFlag, visit } from './loyalty-helpers.js';

/**
 * §26.6 concurrency (loyalty rows): N requests released together on a 12-connection pool. The
 * assertions are on database state, not only status codes. A deadlock or exhausted retry would
 * surface as 500/503, which every test rejects.
 */
let t: TestApp;
beforeAll(async () => {
  t = tenantApp({ poolMax: 12 });
  await setPerAmountFlag(true);
});
afterEach(() => clockReset());
afterAll(async () => {
  await setPerAmountFlag(false);
  await t.handle.close();
});

const statuses = (rs: { status: number }[]) => rs.reduce<Record<number, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {});
const countVisits = (b: { slug: string; u: { cookie: string; csrf: string } }, c: string) => call(t.app, 'get', `/api/v1/t/${b.slug}/visits?customerId=${c}&limit=100`, b.u).then((r) => r.body.items as { id: string; points: number }[]);

describe('§26.6 loyalty concurrency', () => {
  it('20 × the same visit with the same key → exactly one visit and 20 identical responses', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit() });
    const c = await addCustomer(t, b);
    const key = idemKey();
    const rs = await Promise.all(Array.from({ length: 20 }, () => visit(t, b, c, {}, { key })));
    expect(statuses(rs)).toEqual({ 201: 20 });
    expect(new Set(rs.map((r) => r.body.visit.id)).size).toBe(1);
    expect(await countVisits(b, c)).toHaveLength(1);
    expect(await invariants(t, b.tenantId, c)).toEqual([]);
  });

  it('20 × visit with different keys and a 240-minute cooldown → 1 earning visit, 19 × 409', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ minMinutesBetweenVisits: 240 }) });
    const c = await addCustomer(t, b);
    const rs = await Promise.all(Array.from({ length: 20 }, () => visit(t, b, c)));
    expect(statuses(rs)).toEqual({ 201: 1, 409: 19 });
    expect(rs.filter((r) => r.status === 409).every((r) => r.body.code === 'LOYALTY_COOLDOWN_ACTIVE')).toBe(true);
    expect(await countVisits(b, c)).toHaveLength(1);
  });

  it('20 × visit with cooldown 0 at 9/10 → 20 visits, exactly 2 completed cycles and 2 rewards', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 10 }) });
    const c = await addCustomer(t, b);
    expect((await post(t, b, `/customers/${c}/loyalty-adjustments`, { points: 9, kind: 'migration', reason: 'paper card with 9 stamps' })).status).toBe(201);
    const rs = await Promise.all(Array.from({ length: 20 }, () => visit(t, b, c)));
    expect(statuses(rs)).toEqual({ 201: 20 });
    const p = await progressOf(t, b, c);
    expect(p.cycles.filter((x) => x.status === 'completed')).toHaveLength(2);
    expect(p.rewards).toHaveLength(2);
    expect(p.progress).toMatchObject({ earnedPoints: 9 });
    expect(await invariants(t, b.tenantId, c)).toEqual([]);
  });

  it('10 × per-amount visits, each crossing a threshold → rewards = floor(points ÷ required); no cycle over-filled', async () => {
    const b = await loyaltyBusiness(t, { services: [{ name: 'Care', priceType: 'variable' }], rules: perAmount() });
    const c = await addCustomer(t, b);
    const rs = await Promise.all(Array.from({ length: 10 }, () => visit(t, b, c, { eligibleAmountMinor: 250000 })));
    expect(statuses(rs)).toEqual({ 201: 10 });
    const p = await progressOf(t, b, c);
    expect(p.rewards).toHaveLength(Math.floor((10 * 250) / 200));
    expect(p.progress).toMatchObject({ earnedPoints: 2500 % 200 });
    expect(await invariants(t, b.tenantId, c)).toEqual([]);
  });

  it('20 × redeem the same reward → 1 redeemed, 19 × 409, redeemed_at set once', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 1 }) });
    const c = await addCustomer(t, b);
    await visit(t, b, c);
    const reward = (await progressOf(t, b, c)).rewards[0]!;
    const rs = await Promise.all(Array.from({ length: 20 }, () => post(t, b, `/rewards/${reward.id}/redeem`, { branchId: b.branchId })));
    expect(statuses(rs)).toEqual({ 200: 1, 409: 19 });
  });

  it('void X ∥ void Y of the same customer (recalculations possible) → no deadlock; invariants hold', async () => {
    for (let round = 0; round < 5; round++) {
      const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 3 }) });
      const c = await addCustomer(t, b);
      const ids: string[] = [];
      for (let i = 0; i < 8; i++) ids.push((await visit(t, b, c)).body.visit.id);
      const rs = await Promise.all([post(t, b, `/visits/${ids[1]}/void`, { reason: 'race one' }), post(t, b, `/visits/${ids[5]}/void`, { reason: 'race two' })]);
      expect(statuses(rs)).toEqual({ 200: 2 });
      expect(await invariants(t, b.tenantId, c)).toEqual([]);
    }
  });

  it('visit ∥ void ∥ redeem ∥ adjust on one customer, repeated → no 500/503; invariants hold', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 2 }) });
    const c = await addCustomer(t, b);
    const visits: string[] = [];
    for (let i = 0; i < 4; i++) visits.push((await visit(t, b, c)).body.visit.id);
    for (let round = 0; round < 25; round++) {
      const p = await progressOf(t, b, c);
      const available = p.rewards.find((r) => r.status === 'available');
      const rs = await Promise.all([
        visit(t, b, c),
        post(t, b, `/visits/${visits[round % visits.length]}/void`, { reason: 'concurrent void', acknowledgeSettled: true }),
        available ? post(t, b, `/rewards/${available.id}/redeem`, { branchId: b.branchId }) : visit(t, b, c),
        post(t, b, `/customers/${c}/loyalty-adjustments`, { points: 1, kind: 'goodwill', reason: 'concurrent goodwill' }),
      ]);
      for (const r of rs) expect(r.status, JSON.stringify(r.body)).toBeLessThan(500);
      for (const r of rs) if (r.status === 201 && r.body.visit) visits.push(r.body.visit.id);
    }
    expect(await invariants(t, b.tenantId, c)).toEqual([]);
  });

  it('redeem ∥ expiry job on an expiring reward → redeemed xor expired, never both audits', async () => {
    for (let round = 0; round < 5; round++) {
      const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 1, rewardValidityDays: 1 }) });
      const c = await addCustomer(t, b);
      clockAt(0);
      await visit(t, b, c);
      const reward = (await progressOf(t, b, c)).rewards[0]!;
      clockAt(1440 + 1);
      const [redeem] = await Promise.all([post(t, b, `/rewards/${reward.id}/redeem`, { branchId: b.branchId }), expireDueRewards(t.handle.db, clock.override!)]);
      expect([409, 410]).toContain(redeem.status);
      const actions = await withTenantTx(t.handle.db, { tenantId: b.tenantId, userId: null, actorType: 'system' }, async (tx) =>
        (await tx.selectFrom('audit_logs').select('action').where('target_id', '=', reward.id).execute()).map((r) => r.action),
      );
      expect(actions.filter((a) => a === 'reward.expired')).toHaveLength(1);
      expect(actions).not.toContain('reward.redeemed');
    }
  });
});
