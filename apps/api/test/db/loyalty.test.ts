import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { clock } from '../../src/core/db/clock.js';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { expireDueRewards } from '../../src/modules/loyalty/index.js';
import { TEST_DB } from './env.js';
import { call, idemKey, tenantApp, type TestApp } from './helpers.js';
import {
  addCustomer,
  addMember,
  clockAt,
  clockReset,
  invariants,
  loyaltyBusiness,
  perAmount,
  perVisit,
  post,
  progressOf,
  setPerAmountFlag,
  visit,
  type Biz,
} from './loyalty-helpers.js';

/** Phase 6: program rules, T1–T7 through the API, §11.15 worked examples, §26.15 amount controls. */
let t: TestApp;
let owner: pg.Client;

beforeAll(async () => {
  t = tenantApp();
  owner = new pg.Client({ connectionString: TEST_DB.owner });
  await owner.connect();
  await setPerAmountFlag(true);
});
afterEach(() => clockReset());
afterAll(async () => {
  await setPerAmountFlag(false);
  await owner.end();
  await t.handle.close();
});

const ageReauth = (userId: string) => owner.query(`update sessions set reauthenticated_at = now() - interval '11 minutes' where user_id = $1`, [userId]);
/** Audit actions for a target, read as lp_app under the tenant's RLS context. */
const auditActions = (tenantId: string, targetId: string) =>
  withTenantTx(t.handle.db, { tenantId, userId: null, actorType: 'system' }, async (tx) =>
    (await tx.selectFrom('audit_logs').select('action').where('target_id', '=', targetId).orderBy('created_at').orderBy('id').execute()).map((r) => r.action),
  );

describe('program rules (T6, B-12)', () => {
  it('starts as a draft; templates prefill valid rules; saving creates version 1; activation needs a version', async () => {
    const b = await loyaltyBusiness(t, { category: 'barbershop', services: [{ name: 'Haircut', priceType: 'fixed', priceMinor: 15000 }] });
    const draft = await call(t.app, 'get', `/api/v1/t/${b.slug}/loyalty/program`, b.u);
    expect(draft.body).toMatchObject({ status: 'draft', version: null });
    expect((await call(t.app, 'post', `/api/v1/t/${b.slug}/loyalty/program/activate`, b.u)).body.code).toBe('PROGRAM_INCOMPLETE');

    const tpl = await call(t.app, 'get', `/api/v1/t/${b.slug}/loyalty/templates?locale=fr`, b.u);
    expect(tpl.status).toBe(200);
    const stamp = tpl.body.items[0];
    expect(stamp).toMatchObject({ earningModel: 'per_visit', availableInPlan: true });
    // The template's "Haircut" reward resolves to a service only when one was created from that template.
    expect(stamp.rules.reward.type).toBe('free_service');
    const rules = { ...stamp.rules, reward: { ...stamp.rules.reward, serviceId: b.services.Haircut } };
    const put = await call(t.app, 'put', `/api/v1/t/${b.slug}/loyalty/program?locale=fr`, b.u).send(rules);
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect(put.body.version).toMatchObject({ versionNo: 1, earningModel: 'per_visit', requiredPoints: 10, rewardText: 'Coupe offerte' });
    expect(put.body.activeCyclesKeepPreviousRules).toBe(0);
    expect((await call(t.app, 'post', `/api/v1/t/${b.slug}/loyalty/program/activate`, b.u)).body).toEqual({ status: 'active' });
    // Archiving the current reward service is blocked.
    const archive = await call(t.app, 'patch', `/api/v1/t/${b.slug}/services/${b.services.Haircut}`, b.u).send({ status: 'archived' });
    expect(archive.body.code).toBe('SERVICE_IN_ACTIVE_REWARD');
  });

  it('rejects foreign model fields (400), missing eligibility, invalid reward service and models outside the plan', async () => {
    const b = await loyaltyBusiness(t, { plan: 'starter' });
    const put = (body: Record<string, unknown>) => call(t.app, 'put', `/api/v1/t/${b.slug}/loyalty/program`, b.u).send(body);
    expect((await put({ ...perVisit()(), amountUnitMinor: 1000 })).status).toBe(400);
    expect((await put({ ...perVisit()(), allServicesEligible: false })).body.code).toBe('NO_ELIGIBLE_SERVICES');
    expect((await put({ ...perVisit()(), reward: { type: 'free_service', serviceId: '0195f0a0-0000-7000-8000-000000000009', name: 'X' } })).body.code).toBe('REWARD_SERVICE_INVALID');
    // §28 P6 acceptance: a plan without per_amount cannot create such a version.
    const r = await put(perAmount()());
    expect(r.status).toBe(402);
    expect(r.body.code).toBe('EARNING_MODEL_NOT_IN_PLAN');
  });

  it('per_amount needs the platform flag (DEC-25)', async () => {
    const b = await loyaltyBusiness(t);
    await setPerAmountFlag(false);
    try {
      expect((await call(t.app, 'put', `/api/v1/t/${b.slug}/loyalty/program`, b.u).send(perAmount()())).body.code).toBe('EARNING_MODEL_NOT_IN_PLAN');
    } finally {
      await setPerAmountFlag(true);
    }
    expect((await call(t.app, 'put', `/api/v1/t/${b.slug}/loyalty/program`, b.u).send(perAmount()())).status).toBe(200);
  });

  it('a rule change creates version n+1; active cycles keep their version (§11.3 rule 1)', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 3 }) });
    const c = await addCustomer(t, b);
    expect((await visit(t, b, c)).status).toBe(201);
    const put = await call(t.app, 'put', `/api/v1/t/${b.slug}/loyalty/program`, b.u).send(perVisit({ requiredPoints: 5, pointsPerVisit: 2 })());
    expect(put.body.version.versionNo).toBe(2);
    expect(put.body.activeCyclesKeepPreviousRules).toBe(1);
    // The active cycle finishes under v1 (1 point per visit, 3 required); the next opens under v2.
    await visit(t, b, c);
    const third = await visit(t, b, c);
    expect(third.body.pointsEarned).toBe(1);
    expect(third.body.rewardsIssued).toHaveLength(1);
    expect(third.body.progress).toMatchObject({ earnedPoints: 0, requiredPoints: 5 });
    expect((await visit(t, b, c)).body.pointsEarned).toBe(2);
    const versions = await call(t.app, 'get', `/api/v1/t/${b.slug}/loyalty/program/versions`, b.u);
    expect(versions.body.items.map((v: { versionNo: number }) => v.versionNo)).toEqual([2, 1]);
    expect(await invariants(t, b.tenantId, c)).toEqual([]);
  });

  it('preview computes example outcomes without writing', async () => {
    const b = await loyaltyBusiness(t, { services: [{ name: 'Facial', priceType: 'fixed', priceMinor: 45000 }] });
    const res = await call(t.app, 'post', `/api/v1/t/${b.slug}/loyalty/program/preview?locale=en`, b.u).send({ rules: perAmount()() });
    expect(res.body).toMatchObject({ pointsForSample: 45, visitsToReward: 5, rewardText: '20.000 TND off' });
    expect((await call(t.app, 'get', `/api/v1/t/${b.slug}/loyalty/program`, b.u)).body.version).toBeNull();
  });
});

describe('§11.15 worked examples through the API', () => {
  it('A. car wash, per visit: cooldown, overflow reward, void B, redemption, void C', async () => {
    const b = await loyaltyBusiness(t, { category: 'car_wash_detailing', services: [{ name: 'Wash', priceMinor: 10000 }], rules: perVisit({ minMinutesBetweenVisits: 120 }) });
    const c = await addCustomer(t, b);
    const washes: string[] = [];
    for (let i = 0; i < 9; i++) {
      clockAt(i * 180);
      const r = await visit(t, b, c);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      washes.push(r.body.visit.id);
      if (i === 7) expect(r.body.rewardsIssued).toHaveLength(1);
    }
    clockAt(8 * 180 + 30);
    const tooSoon = await visit(t, b, c);
    expect(tooSoon.status).toBe(409);
    expect(tooSoon.body.code).toBe('LOYALTY_COOLDOWN_ACTIVE');
    let p = await progressOf(t, b, c);
    expect(p.progress).toMatchObject({ earnedPoints: 1, requiredPoints: 8 });
    const r1 = p.rewards[0]!;

    const preview = await call(t.app, 'get', `/api/v1/t/${b.slug}/visits/${washes[2]}/void-preview`, b.u);
    expect(preview.body).toMatchObject({ case: 'B', effect: 'recalculated', progressAfter: { earnedPoints: 0 } });
    const v3 = await post(t, b, `/visits/${washes[2]}/void`, { reason: 'wrong customer' });
    expect(v3.body).toMatchObject({ effect: 'recalculated', recalculation: { cyclesSuperseded: 2, rewardsCancelled: 1, rewardsIssued: 1 } });
    p = await progressOf(t, b, c);
    expect(p.progress).toMatchObject({ earnedPoints: 0 });
    expect(p.rewards.find((r) => r.id === r1.id)!.status).toBe('cancelled');
    const r1b = p.rewards.find((r) => r.status === 'available')!;
    const ninth = (await call(t.app, 'get', `/api/v1/t/${b.slug}/visits/${washes[8]}`, b.u)).body.visit.occurredAt;
    expect(new Date(r1b.issuedAt).toISOString()).toBe(new Date(ninth).toISOString());

    expect((await post(t, b, `/rewards/${r1b.id}/redeem`, { branchId: b.branchId })).status).toBe(200);
    const c5 = await post(t, b, `/visits/${washes[4]}/void`, { reason: 'duplicate' });
    expect(c5.status).toBe(409);
    expect(c5.body.code).toBe('VOID_AFFECTS_SETTLED_CYCLE');
    const ack = await post(t, b, `/visits/${washes[4]}/void`, { reason: 'duplicate', acknowledgeSettled: true });
    expect(ack.body.effect).toBe('written_off_settled');
    expect((await progressOf(t, b, c)).progress).toMatchObject({ earnedPoints: 0 });
    expect(await invariants(t, b.tenantId, c)).toEqual([]);
  });

  it('B. spa, per amount: multi-threshold visit, void B, partial refund', async () => {
    const b = await loyaltyBusiness(t, { category: 'spa_wellness', services: [{ name: 'Massage', priceType: 'variable' }], rules: perAmount() });
    const c = await addCustomer(t, b);
    const v1 = await visit(t, b, c, { eligibleAmountMinor: '145.500' });
    expect(v1.body).toMatchObject({ pointsEarned: 145, amountSource: 'entered_no_suggestion' });
    const v2 = await visit(t, b, c, { eligibleAmountMinor: 310000 });
    expect(v2.body.pointsEarned).toBe(310);
    expect(v2.body.rewardsIssued).toHaveLength(2);
    expect(v2.body.progress).toMatchObject({ earnedPoints: 55, requiredPoints: 200 });
    const v = await call(t.app, 'get', `/api/v1/t/${b.slug}/visits/${v2.body.visit.id}`, b.u);
    expect(v.body.ledgerEntries.map((e: { points: number }) => e.points)).toEqual([55, 200, 55]);

    const voided = await post(t, b, `/visits/${v2.body.visit.id}/void`, { reason: 'refunded in full' });
    expect(voided.body).toMatchObject({ effect: 'recalculated', recalculation: { rewardsCancelled: 2, rewardsIssued: 0 } });
    expect((await progressOf(t, b, c)).progress).toMatchObject({ earnedPoints: 145 });

    const refund = await post(t, b, `/visits/${v1.body.visit.id}/partial-refund`, { refundAmountMinor: '10.000', reason: 'one product returned' });
    expect(refund.status, JSON.stringify(refund.body)).toBe(201);
    expect(refund.body).toMatchObject({ pointsRemoved: 10, refundedTotalMinor: 10000, progress: { earnedPoints: 135 } });
    expect(await invariants(t, b.tenantId, c)).toEqual([]);
  });
});

describe('§26.15 amount controls, review and partial refunds', () => {
  let b: Biz;
  let staff: Awaited<ReturnType<typeof addMember>>;
  let manager: Awaited<ReturnType<typeof addMember>>;
  beforeAll(async () => {
    b = await loyaltyBusiness(t, {
      services: [
        { name: 'Fixed', priceType: 'fixed', priceMinor: 25000 },
        { name: 'From', priceType: 'from', priceMinor: 40000 },
        { name: 'Free', priceType: 'free' },
        { name: 'Variable', priceType: 'variable' },
        { name: 'Other', priceType: 'fixed', priceMinor: 99000 },
      ],
      rules: (s) => ({ ...perAmount({ amountReviewThresholdMinor: 300000 })(), allServicesEligible: false, eligibleServices: ['Fixed', 'From', 'Free', 'Variable'].map((n) => ({ serviceId: s[n] })) }),
    });
    staff = await addMember(t, b.tenantId, 'staff');
    manager = await addMember(t, b.tenantId, 'manager');
  });
  const lines = (...names: string[]) => names.map((n) => ({ serviceId: b.services[n]!, quantity: 1 }));
  const quote = (body: Record<string, unknown>) => call(t.app, 'post', `/api/v1/t/${b.slug}/visits/quote`, b.u).send({ branchId: b.branchId, source: 'qr_scan', ...body });

  it('suggestion: fixed/from/free count, non-eligible excluded, variable → null; client suggestion ignored', async () => {
    const c = await addCustomer(t, b);
    expect((await quote({ customerId: c, lines: [{ serviceId: b.services.Fixed, quantity: 2 }, ...lines('From', 'Free', 'Other')] })).body).toMatchObject({ suggestedEligibleAmountMinor: 90000, amountRequired: true });
    expect((await quote({ customerId: c, lines: lines('Fixed', 'Variable') })).body.suggestedEligibleAmountMinor).toBeNull();
    expect((await quote({ customerId: c, lines: lines('Fixed'), suggestedEligibleAmountMinor: 1 })).status).toBe(400);
  });

  it('classification and permissions: staff increase 403, staff decrease 201, manager increase 201 + flag', async () => {
    const c = await addCustomer(t, b);
    const ok1 = await visit(t, b, c, { lines: lines('Fixed'), eligibleAmountMinor: 25000 });
    expect(ok1.body.amountSource).toBe('suggested');
    expect((await visit(t, b, c, { lines: lines('Fixed'), eligibleAmountMinor: 20000 })).body.code).toBe('AMOUNT_OVERRIDE_REASON_REQUIRED');
    const up = await visit(t, b, c, { lines: lines('Fixed'), eligibleAmountMinor: 30000, amountOverrideReason: 'extra product' }, { as: staff });
    expect(up.status).toBe(403);
    expect(up.body.permission).toBe('visits:amount_override');
    const down = await visit(t, b, c, { lines: lines('Fixed'), eligibleAmountMinor: 20000, amountOverrideReason: 'loyal discount' }, { as: staff });
    expect(down.status).toBe(201);
    expect(down.body).toMatchObject({ amountSource: 'override', reviewStatus: 'not_required' });
    const mgr = await visit(t, b, c, { lines: lines('Fixed'), eligibleAmountMinor: 30000, amountOverrideReason: 'extra product' }, { as: manager });
    expect(mgr.status).toBe(201);
    expect(mgr.body.visit.reviewFlags).toEqual(['amount_increased']);
    expect(mgr.body.reviewStatus).toBe('pending');
    expect(await auditActions(b.tenantId, mgr.body.visit.id)).toEqual(['visit.created', 'visit.amount_overridden']);
  });

  it('validation: negative 400, zero → 0 points, above total 422, float-like 400, "145.5" → 145500, not per_amount 400', async () => {
    const c = await addCustomer(t, b);
    expect((await visit(t, b, c, { lines: lines('Variable'), eligibleAmountMinor: -1 })).status).toBe(400);
    expect((await visit(t, b, c, { lines: lines('Variable'), eligibleAmountMinor: '145.5001' })).status).toBe(400);
    const zero = await visit(t, b, c, { lines: lines('Variable'), eligibleAmountMinor: 0 });
    expect(zero.body.pointsEarned).toBe(0);
    expect((await visit(t, b, c, { lines: lines('Variable'), eligibleAmountMinor: 50000, amountMinor: 40000 })).body.code).toBe('AMOUNT_EXCEEDS_TOTAL');
    expect((await visit(t, b, c, { lines: lines('Variable') })).body.code).toBe('AMOUNT_REQUIRED');
    const s = await visit(t, b, c, { lines: lines('Variable'), eligibleAmountMinor: '145.5' });
    expect(s.body.visit.eligibleAmountMinor).toBe(145500);
    const pv = await loyaltyBusiness(t, { rules: perVisit() });
    const pc = await addCustomer(t, pv);
    expect((await visit(t, pv, pc, { eligibleAmountMinor: 1000 })).status).toBe(400);
    expect((await visit(t, pv, pc, { amountMinor: 1000 })).status).toBe(400); // amount entry off by default
  });

  it('review: above threshold → pending; accept → accepted; accept again → 409; void of pending → voided', async () => {
    const c = await addCustomer(t, b);
    const big = await visit(t, b, c, { lines: lines('Variable'), eligibleAmountMinor: 300000 });
    expect(big.body.visit.reviewFlags).toEqual(['above_review_threshold']);
    expect((await post(t, b, `/visits/${big.body.visit.id}/review`, { note: 'checked' }, staff)).status).toBe(403);
    const acc = await post(t, b, `/visits/${big.body.visit.id}/review`, { note: 'checked' }, manager);
    expect(acc.body.visit).toMatchObject({ reviewStatus: 'accepted', reviewNote: 'checked' });
    expect((await post(t, b, `/visits/${big.body.visit.id}/review`, {}, manager)).body.code).toBe('VISIT_NOT_PENDING_REVIEW');
    const big2 = await visit(t, b, c, { lines: lines('Variable'), eligibleAmountMinor: 350000 });
    const v = await post(t, b, `/visits/${big2.body.visit.id}/void`, { reason: 'typo in amount' }, manager);
    expect(v.body.visit).toMatchObject({ status: 'voided', reviewStatus: 'voided' });
    const pending = await call(t.app, 'get', `/api/v1/t/${b.slug}/visits?reviewStatus=pending&customerId=${c}`, b.u);
    expect(pending.body.items).toEqual([]);
    expect(await invariants(t, b.tenantId, c)).toEqual([]);
  });

  it('partial refunds: cumulative limit (I13), progress limit, capped visits, immutability after', async () => {
    const c = await addCustomer(t, b);
    const v = await visit(t, b, c, { lines: lines('Variable'), eligibleAmountMinor: 50000 });
    expect((await post(t, b, `/visits/${v.body.visit.id}/partial-refund`, { refundAmountMinor: 60000, reason: 'too much refunded' })).body.code).toBe('REFUND_EXCEEDS_AMOUNT');
    expect((await post(t, b, `/visits/${v.body.visit.id}/partial-refund`, { refundAmountMinor: 20000, reason: 'returned an item' }, staff)).status).toBe(403);
    expect((await post(t, b, `/visits/${v.body.visit.id}/partial-refund`, { refundAmountMinor: 20000, reason: 'returned an item' })).body.pointsRemoved).toBe(20);
    expect((await post(t, b, `/visits/${v.body.visit.id}/partial-refund`, { refundAmountMinor: 30000, reason: 'returned the rest' })).body).toMatchObject({ pointsRemoved: 30, refundedTotalMinor: 50000 });
    expect((await post(t, b, `/visits/${v.body.visit.id}/partial-refund`, { refundAmountMinor: 1, reason: 'one more millime' })).body.code).toBe('REFUND_EXCEEDS_AMOUNT');
    // A refund larger than the active progress: 409 (the owner may void instead).
    const c2 = await addCustomer(t, b);
    const big = await visit(t, b, c2, { lines: lines('Variable'), eligibleAmountMinor: 250000 }); // 250 → reward + 50
    expect((await post(t, b, `/visits/${big.body.visit.id}/partial-refund`, { refundAmountMinor: 100000, reason: 'large return' })).body).toMatchObject({ code: 'ADJUSTMENT_EXCEEDS_PROGRESS', available: 50 });
    // Capped: 600 TND → 400 points; refunding 100 TND leaves 500 TND → still 400: nothing to remove.
    const c3 = await addCustomer(t, b);
    const capped = await visit(t, b, c3, { lines: lines('Variable'), eligibleAmountMinor: 600000 });
    expect(capped.body).toMatchObject({ pointsEarned: 400, capped: true });
    expect((await post(t, b, `/visits/${capped.body.visit.id}/partial-refund`, { refundAmountMinor: 100000, reason: 'partial return' })).body).toMatchObject({ code: 'REFUND_NOT_APPLICABLE', reason: 'no_points_to_remove' });
    for (const id of [c, c2, c3]) expect(await invariants(t, b.tenantId, id)).toEqual([]);
  });
});

describe('rewards: redemption (T2), cancellation (T5), expiry (T7)', () => {
  it('redeems once; an expired reward answers 410 and the expiry is committed; replay → same 410', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 1, rewardValidityDays: 1 }) });
    const c = await addCustomer(t, b);
    clockAt(0);
    await visit(t, b, c);
    await visit(t, b, c);
    const [r1, r2] = (await progressOf(t, b, c)).rewards;
    expect((await post(t, b, `/rewards/${r1!.id}/redeem`, { branchId: b.branchId, redeemedValueMinor: '15.000' })).body.reward).toMatchObject({ status: 'redeemed', redeemedValueMinor: 15000 });
    expect((await post(t, b, `/rewards/${r1!.id}/redeem`, { branchId: b.branchId })).body).toMatchObject({ code: 'REWARD_NOT_AVAILABLE', rewardStatus: 'redeemed' });
    clockAt(2 * 1440);
    const key = idemKey();
    const first = await call(t.app, 'post', `/api/v1/t/${b.slug}/rewards/${r2!.id}/redeem`, b.u).set('Idempotency-Key', key).send({ branchId: b.branchId });
    expect(first.status).toBe(410);
    expect(first.body.code).toBe('REWARD_EXPIRED');
    const again = await call(t.app, 'post', `/api/v1/t/${b.slug}/rewards/${r2!.id}/redeem`, b.u).set('Idempotency-Key', key).send({ branchId: b.branchId });
    expect(again.status).toBe(410);
    const stored = (await progressOf(t, b, c)).rewards.find((r) => r.id === r2!.id)!;
    expect(stored.status).toBe('expired');
  });

  it('cancel by staff settles the reward; the expiry job expires due rewards one customer at a time', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 1, rewardValidityDays: 3 }) });
    const c = await addCustomer(t, b);
    clockAt(0);
    await visit(t, b, c);
    await visit(t, b, c);
    const [r1, r2] = (await progressOf(t, b, c)).rewards;
    expect((await post(t, b, `/rewards/${r1!.id}/cancel`, { reason: 'given by mistake' })).body.reward).toMatchObject({ status: 'cancelled', cancelKind: 'staff' });
    expect((await post(t, b, `/rewards/${r1!.id}/cancel`, { reason: 'again' })).body.code).toBe('REWARD_NOT_AVAILABLE');
    clockAt(4 * 1440);
    const r = await expireDueRewards(t.handle.db, clock.override!);
    expect(r.rewards).toBeGreaterThanOrEqual(1);
    expect((await progressOf(t, b, c)).rewards.find((x) => x.id === r2!.id)!.status).toBe('expired');
    expect(await invariants(t, b.tenantId, c)).toEqual([]);
  });
});

describe('manual adjustments (T4)', () => {
  it('positive adjustments allocate and may issue rewards; negative only within the active cycle; limits and re-auth', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 10 }) });
    const c = await addCustomer(t, b);
    const adj = (points: number, kind = 'goodwill') => post(t, b, `/customers/${c}/loyalty-adjustments`, { points, kind, reason: 'paper card carried over' });
    expect((await adj(3, 'migration')).body.progress).toMatchObject({ earnedPoints: 3 });
    expect((await adj(-5, 'correction')).body).toMatchObject({ code: 'ADJUSTMENT_EXCEEDS_PROGRESS', available: 3 });
    expect((await adj(11)).body.code).toBe('ADJUSTMENT_TOO_LARGE');
    expect((await adj(-1, 'goodwill')).status).toBe(400);
    await ageReauth(b.u.userId);
    expect((await adj(9)).body.code).toBe('REAUTH_REQUIRED'); // > 3 × points per visit
    expect((await adj(3)).status).toBe(201);
    const staff = await addMember(t, b.tenantId, 'staff');
    expect((await post(t, b, `/customers/${c}/loyalty-adjustments`, { points: 1, kind: 'goodwill', reason: 'nice customer today' }, staff)).status).toBe(403);
    expect(await invariants(t, b.tenantId, c)).toEqual([]);
  });
});

describe('paused programs, idempotency, staff rules and customer views', () => {
  it('a paused program records 0-point visits and still redeems; reactivation resumes earning', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 1 }) });
    const c = await addCustomer(t, b);
    await visit(t, b, c);
    const reward = (await progressOf(t, b, c)).rewards[0]!;
    await call(t.app, 'post', `/api/v1/t/${b.slug}/loyalty/program/pause`, b.u);
    expect((await visit(t, b, c)).body.pointsEarned).toBe(0);
    expect((await post(t, b, `/rewards/${reward.id}/redeem`, { branchId: b.branchId })).status).toBe(200);
    await call(t.app, 'post', `/api/v1/t/${b.slug}/loyalty/program/activate`, b.u);
    expect((await visit(t, b, c)).body.pointsEarned).toBe(1);
  });

  it('the same Idempotency-Key records one visit and replays the response', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit() });
    const c = await addCustomer(t, b);
    const key = idemKey();
    const a1 = await visit(t, b, c, {}, { key });
    const a2 = await visit(t, b, c, {}, { key });
    expect(a2.status).toBe(201);
    expect(a2.body.visit.id).toBe(a1.body.visit.id);
    expect((await call(t.app, 'get', `/api/v1/t/${b.slug}/visits?customerId=${c}`, b.u)).body.items).toHaveLength(1);
  });

  it('staff void only their own visit within the window; draft programs refuse visits', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit() });
    const staff = await addMember(t, b.tenantId, 'staff');
    const c = await addCustomer(t, b);
    clockAt(0);
    const own = await visit(t, b, c, {}, { as: staff });
    const ownerVisit = await visit(t, b, c);
    expect((await post(t, b, `/visits/${ownerVisit.body.visit.id}/void`, { reason: 'not mine' }, staff)).status).toBe(403);
    clockAt(30);
    expect((await post(t, b, `/visits/${own.body.visit.id}/void`, { reason: 'too late' }, staff)).status).toBe(403);
    clockAt(5);
    expect((await post(t, b, `/visits/${own.body.visit.id}/void`, { reason: 'my mistake' }, staff)).status).toBe(200);
    const draft = await loyaltyBusiness(t);
    const dc = await addCustomer(t, draft);
    expect((await visit(t, draft, dc)).body.code).toBe('PROGRAM_NOT_ACTIVE');
  });

  it('customer list, profile, QR resolve and the card show progress in threshold wording', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 2 }) });
    const res = await call(t.app, 'post', `/api/v1/t/${b.slug}/customers`, b.u).set('Idempotency-Key', idemKey()).send({ firstName: 'Sami', noPhone: true, marketingConsent: { granted: false } });
    const c = res.body.customer.id as string;
    const token = (res.body.cardLinkUrl as string).split('/c/')[1]!;
    await visit(t, b, c);
    const list = await call(t.app, 'get', `/api/v1/t/${b.slug}/customers?locale=en`, b.u);
    expect(list.body.items[0].progress).toMatchObject({ earnedPoints: 1, requiredPoints: 2, unitLabelPlural: 'washes' });
    const card = await call(t.app, 'get', '/api/v1/public/card?locale=en').set('Authorization', `Card ${token}`);
    expect(card.body).toMatchObject({ program: { status: 'active', earningModel: 'per_visit' }, progress: { earnedPoints: 1, requiredPoints: 2 }, nextRewardText: 'Free wash' });
    const qr = card.body.qrValue as string;
    const scan = await call(t.app, 'post', `/api/v1/t/${b.slug}/qr/resolve`, b.u).send({ payload: qr });
    expect(scan.body).toMatchObject({ progress: { earnedPoints: 1 }, earningModel: 'per_visit', cooldownUntil: null });
    await visit(t, b, c);
    const profile = await call(t.app, 'get', `/api/v1/t/${b.slug}/customers/${c}?locale=en`, b.u);
    expect(profile.body.availableRewards).toHaveLength(1);
    expect(profile.body.availableRewards[0].text).toBe('Free wash');
  });

  it('category-change preview shows the unchanged program summary', async () => {
    const b = await loyaltyBusiness(t, { category: 'barbershop', rules: perVisit() });
    const p = await call(t.app, 'get', `/api/v1/t/${b.slug}/category-change/preview?to=car_wash_detailing&locale=en`, b.u);
    expect(p.body.loyalty).toMatchObject({ unchanged: true, summary: { status: 'active', earningModel: 'per_visit', requiredPoints: 8, rewardText: 'Free wash' } });
  });

  it('onboarding: the loyalty step is done with a version; activate-program finishes onboarding', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit(), activate: false });
    const s = await call(t.app, 'get', `/api/v1/t/${b.slug}/onboarding`, b.u);
    expect(s.body.checklist.find((x: { key: string }) => x.key === 'loyalty').done).toBe(true);
    expect((await call(t.app, 'post', `/api/v1/t/${b.slug}/onboarding/activate-program`, b.u)).status).toBe(200);
    const after = await call(t.app, 'get', `/api/v1/t/${b.slug}/onboarding`, b.u);
    expect(after.body.checklist.find((x: { key: string }) => x.key === 'activate').done).toBe(true);
    await withTenantTx(t.handle.db, { tenantId: b.tenantId, userId: null, actorType: 'system' }, async (tx) => {
      expect((await tx.selectFrom('loyalty_programs').select('status').where('tenant_id', '=', b.tenantId).executeTakeFirstOrThrow()).status).toBe('active');
    });
  });
});
