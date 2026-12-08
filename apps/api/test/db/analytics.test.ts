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
  it('overview says when points only count visits (per visit, one each), so the home page does not repeat them', async () => {
    const one = await loyaltyBusiness(t, { rules: perVisit() });
    expect((await get(one, '/analytics/overview')).body).toMatchObject({ pointsAreVisits: true, unitLabelSingular: 'wash', unitLabelPlural: 'washes' });
    const two = await loyaltyBusiness(t, { rules: perVisit({ pointsPerVisit: 2 }) });
    expect((await get(two, '/analytics/overview')).body.pointsAreVisits).toBe(false);
  });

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
      unitLabelSingular: 'point',
      pointsAreVisits: false,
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

describe('advanced analytics (P12, §17)', () => {
  it('spend, override directions per member, flagged-amount rate, reviews and visit totals', async () => {
    const b = await loyaltyBusiness(t, { plan: 'business', services: [{ name: 'Fixed', priceType: 'fixed', priceMinor: 25000 }], rules: perAmount({ requiredPoints: 1000, amountReviewThresholdMinor: 100000 }) });
    const c1 = await addCustomer(t, b);
    const c2 = await addCustomer(t, b, 'Nour');
    const line = [{ serviceId: b.services.Fixed!, quantity: 1 }];
    await visit(t, b, c1, { lines: line, eligibleAmountMinor: 25000 }); // suggested
    await visit(t, b, c1, { lines: line, eligibleAmountMinor: 30000, amountOverrideReason: 'extra product' }); // increased → flagged
    await visit(t, b, c2, { lines: line, eligibleAmountMinor: 20000, amountOverrideReason: 'loyal discount' }); // decreased
    await post(t, b, '/customers/' + c2 + '/loyalty-adjustments', { points: 5, kind: 'goodwill', reason: 'sorry for the wait' });

    const spend = await get(b, '/analytics/spend');
    expect(spend.status).toBe(200);
    expect(spend.body).toMatchObject({ currency: 'TND', visitsWithAmount: 3, customers: 2, spendMinor: 75000, averagePerVisitMinor: 25000, averagePerCustomerMinor: 37500 });
    expect(spend.body.byBranch).toEqual([{ id: b.branchId, name: expect.any(String), visits: 3, spendMinor: 75000 }]);

    const rv = await get(b, '/analytics/reviews');
    expect(rv.status).toBe(200);
    expect(rv.body).toMatchObject({ pending: 1, pendingOlderThan7d: 0, pendingByFlag: { amount_increased: { count: 1, olderThan7d: 0 } }, reviewed: 0, medianHoursToReview: null });
    expect(rv.body.overrides).toMatchObject({ total: 2, increased: 1, decreased: 1, flaggedAmountRate: 1 / 3 });
    expect(rv.body.overrides.byMember).toEqual([{ id: expect.any(String), name: expect.any(String), increased: 1, decreased: 1 }]);
    const pending = (await get(b, '/visits?reviewStatus=pending')).body.items[0];
    await post(t, b, `/visits/${pending.id}/review`, {});
    const after = await get(b, '/analytics/reviews');
    expect(after.body).toMatchObject({ pending: 0, reviewed: 1 });
    expect(after.body.medianHoursToReview).toBeGreaterThanOrEqual(0);

    const vs = await get(b, '/analytics/visits');
    expect(vs.body.totals).toMatchObject({ visits: 3, points: 75, adjustmentsGiven: 5, adjustmentsRemoved: 0 });
    expect(vs.body.byService).toEqual([{ id: b.services.Fixed, name: 'Fixed', visits: 3, quantity: 3 }]);
    expect(vs.body.byBranch[0]).toMatchObject({ id: b.branchId, visits: 3 });
    const rw = await get(b, '/analytics/rewards');
    expect(rw.body.cycleCompletion).toEqual({ started: 0, completed: 0, rate: null }); // no cycle is 90 days old
  });

  it('spend needs analytics_advanced; review overrides are hidden without it', async () => {
    const s = await loyaltyBusiness(t, { plan: 'starter', rules: perVisit() });
    const spend = await get(s, '/analytics/spend');
    expect([spend.status, spend.body.code]).toEqual([402, 'FEATURE_NOT_IN_PLAN']);
    const rv = await get(s, '/analytics/reviews');
    expect(rv.status).toBe(200);
    expect(rv.body).toMatchObject({ advanced: false, overrides: null });
    expect((await get(s, '/analytics/rewards')).body.cycleCompletion).toBeNull();
  });
});
