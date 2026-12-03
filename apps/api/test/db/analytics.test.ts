import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { call, tenantApp, type TestApp } from './helpers.js';
import { addCustomer, addMember, loyaltyBusiness, perAmount, perVisit, post, setPerAmountFlag, visit } from './loyalty-helpers.js';

/** Phase 8 backend: analytics (§17, §19.7), audit query (B-18) and the enriched lists (B-09, B-11). */
let t: TestApp;
beforeAll(async () => {
  t = tenantApp();
  await setPerAmountFlag(true);
});
afterAll(async () => {
  await setPerAmountFlag(false);
  await t.handle.close();
});

const get = (b: { slug: string; u: { cookie: string; csrf: string } }, path: string, as?: { cookie: string; csrf: string }) => call(t.app, 'get', `/api/v1/t/${b.slug}${path}`, as ?? b.u);

describe('analytics', () => {
  it('overview counts today’s visits, points, rewards, reviews, write-offs and uses the unit label', async () => {
    const b = await loyaltyBusiness(t, { services: [{ name: 'Care', priceType: 'variable' }], rules: perAmount({ requiredPoints: 100, amountReviewThresholdMinor: 150000, unitLabelPlural: 'stars' }) });
    const c1 = await addCustomer(t, b);
    const c2 = await addCustomer(t, b, 'Nour');
    const v1 = await visit(t, b, c1, { eligibleAmountMinor: 120000 }); // reward + 20
    await visit(t, b, c2, { eligibleAmountMinor: 200000 }); // flagged for review, 2 rewards
    const reward = (await get(b, `/rewards?customerId=${c1}`)).body.items[0];
    await post(t, b, `/rewards/${reward.id}/redeem`, { branchId: b.branchId });
    await post(t, b, `/visits/${v1.body.visit.id}/void`, { reason: 'settled already', acknowledgeSettled: true }); // write-off
    const o = await get(b, '/analytics/overview');
    expect(o.status).toBe(200);
    expect(o.body).toMatchObject({
      unitLabelPlural: 'stars',
      customers: 2,
      newCustomers30d: 2,
      visitsToday: 1, // the voided visit no longer counts
      visitsMonth: 1,
      pointsMonth: 320,
      rewardsAvailable: 2,
      rewardsRedeemed30d: 1,
      pendingReviews: 1,
      writeOffsMonth: 1,
      advanced: true,
    });
    const s = await get(b, '/analytics/visits?granularity=day');
    expect(s.body.series.at(-1)).toMatchObject({ visits: 1, points: 200 });
    expect((await get(b, '/analytics/rewards')).body).toMatchObject({ issued: 3, redeemed: 1, available: 2, redemptionRate: 1 });
    expect((await get(b, '/analytics/customers')).body).toMatchObject({ total: 2, new: 2, returning: 0 });
    const month = new Date().toISOString().slice(0, 7);
    expect((await get(b, `/analytics/write-offs?month=${month}`)).body.items).toHaveLength(1);
  });

  it('staff activity needs analytics_advanced; staff role cannot read analytics', async () => {
    const starter = await loyaltyBusiness(t, { plan: 'starter', rules: perVisit() });
    expect((await get(starter, '/analytics/staff')).body.code).toBe('FEATURE_NOT_IN_PLAN');
    const staffUser = await addMember(t, starter.tenantId, 'staff');
    expect((await get(starter, '/analytics/overview', staffUser)).status).toBe(403);
    const b = await loyaltyBusiness(t, { plan: 'business', rules: perVisit() });
    const c = await addCustomer(t, b);
    await visit(t, b, c);
    const res = await get(b, '/analytics/staff');
    expect(res.status).toBe(200);
    expect(res.body.members[0]).toMatchObject({ visits: 1, voids: 0, redemptions: 0 });
  });
});

describe('audit query (B-18) and enriched lists', () => {
  it('filters by action group and target, pages with a cursor, and names actor and customer', async () => {
    const b = await loyaltyBusiness(t, { services: [{ name: 'Polish', priceMinor: 20000 }], rules: perVisit({ requiredPoints: 2 }) });
    const c = await addCustomer(t, b, 'Lina');
    for (let i = 0; i < 3; i++) await visit(t, b, c);
    const all = await get(b, '/audit?action=visit&limit=2');
    expect(all.body.items).toHaveLength(2);
    expect(all.body.items[0]).toMatchObject({ action: 'visit.created', actorType: 'user' });
    expect(all.body.items[0].actorName).toBeTruthy();
    const next = await get(b, `/audit?action=visit&limit=2&cursor=${all.body.nextCursor}`);
    expect(next.body.items).toHaveLength(1);
    const customerAudit = await get(b, `/audit?targetId=${c}`);
    expect(customerAudit.body.items.map((x: { action: string }) => x.action)).toContain('customer.created');
    expect(customerAudit.body.items[0].targetName).toBe('Lina');
    const staffUser = await addMember(t, b.tenantId, 'staff');
    expect((await get(b, '/audit', staffUser)).status).toBe(403);

    const visits = await get(b, `/visits?customerId=${c}`);
    expect(visits.body.items[0]).toMatchObject({ customer: { name: 'Lina' }, services: [{ name: 'Polish', quantity: 1 }], branchName: expect.any(String), recordedByName: expect.any(String) });
    const reward = (await get(b, '/rewards?status=available')).body.items[0];
    expect(reward.customerName).toBe('Lina');
    await post(t, b, `/rewards/${reward.id}/redeem`, { branchId: b.branchId });
    const redeemed = (await get(b, '/rewards?status=redeemed')).body.items[0];
    expect(redeemed).toMatchObject({ redeemedBranchName: expect.any(String), redeemedByName: expect.any(String) });
    expect((await get(b, `/customers/${c}`)).body.lastServiceIds).toEqual([b.services.Polish]);
  });

  it('analytics and audit never read another business', async () => {
    const a = await loyaltyBusiness(t, { rules: perVisit() });
    const other = await loyaltyBusiness(t, { rules: perVisit() });
    const c = await addCustomer(t, other);
    await visit(t, other, c);
    expect((await get(a, '/analytics/overview')).body).toMatchObject({ customers: 0, visitsToday: 0 });
    expect((await get(a, `/audit?targetId=${c}`)).body.items).toEqual([]);
    await withTenantTx(t.handle.db, { tenantId: a.tenantId, userId: null, actorType: 'system' }, async (tx) => {
      expect(await tx.selectFrom('visits').select('id').execute()).toEqual([]);
    });
  });
});
