import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  classifyAmountEntry,
  cooldownUntil,
  partialRefundPoints,
  pointsForVisit,
  reviewFlags,
  suggestEligibleAmount,
  type ServicePrice,
  type VersionRules,
} from '../../src/modules/loyalty/engine.js';
import { LoyaltyModel, rules } from './loyalty-model.js';

const lines = (...ids: string[]) => ids.map((serviceId) => ({ serviceId, quantity: 1 }));

describe('pointsForVisit (§11.4)', () => {
  it('per_visit: points if any line is eligible; quantities do not multiply', () => {
    const v = rules('v', { allServicesEligible: false, servicePoints: new Map([['a', null]]), pointsPerVisit: 2 });
    expect(pointsForVisit(true, v, { lines: [{ serviceId: 'a', quantity: 3 }] })).toMatchObject({ points: 2, capped: false });
    expect(pointsForVisit(true, v, { lines: lines('b') })).toMatchObject({ points: 0 });
  });
  it('per_service: Σ points × quantity over eligible lines, capped', () => {
    const v = rules('v', { earningModel: 'per_service', pointsPerVisit: null, allServicesEligible: false, servicePoints: new Map([['a', 3], ['b', 5]]), maxPointsPerVisit: 10, requiredPoints: 20 });
    expect(pointsForVisit(true, v, { lines: [{ serviceId: 'a', quantity: 2 }, { serviceId: 'c', quantity: 1 }] })).toMatchObject({ points: 6, capped: false });
    expect(pointsForVisit(true, v, { lines: [{ serviceId: 'a', quantity: 2 }, { serviceId: 'b', quantity: 1 }] })).toMatchObject({ points: 10, capped: true });
  });
  it('per_amount: floor(eligible ÷ unit) × per unit, capped; amount required', () => {
    const v = rules('v', { earningModel: 'per_amount', pointsPerVisit: null, amountUnitMinor: 1000, pointsPerAmountUnit: 1, maxPointsPerVisit: 400, requiredPoints: 200 });
    expect(pointsForVisit(true, v, { lines: lines('a'), eligibleAmountMinor: 145500 })).toMatchObject({ points: 145 });
    expect(pointsForVisit(true, v, { lines: lines('a'), eligibleAmountMinor: 999_000 })).toMatchObject({ points: 400, capped: true });
    expect(pointsForVisit(true, v, { lines: lines('a'), eligibleAmountMinor: 0 })).toMatchObject({ points: 0 });
    expect(pointsForVisit(true, v, { lines: lines('a') })).toEqual({ error: 'AMOUNT_REQUIRED' });
  });
  it('a paused program earns 0', () => {
    expect(pointsForVisit(false, rules('v'), { lines: lines('a') })).toMatchObject({ points: 0 });
  });
  it('cooldown uses the current version and 0 disables it', () => {
    const at = new Date('2027-01-01T10:00:00Z');
    expect(cooldownUntil(at, rules('v', { minMinutesBetweenVisits: 120 }))?.toISOString()).toBe('2027-01-01T12:00:00.000Z');
    expect(cooldownUntil(at, rules('v', { minMinutesBetweenVisits: 0 }))).toBeNull();
    expect(cooldownUntil(null, rules('v', { minMinutesBetweenVisits: 120 }))).toBeNull();
  });
});

describe('amount controls (§11.16, §26.15 suggestion and classification)', () => {
  const prices = new Map<string, ServicePrice>([
    ['fixed', { id: 'fixed', priceType: 'fixed', priceMinor: 25000 }],
    ['from', { id: 'from', priceType: 'from', priceMinor: 40000 }],
    ['free', { id: 'free', priceType: 'free', priceMinor: null }],
    ['variable', { id: 'variable', priceType: 'variable', priceMinor: null }],
    ['other', { id: 'other', priceType: 'fixed', priceMinor: 99000 }],
  ]);
  const v = rules('v', { allServicesEligible: false, servicePoints: new Map(['fixed', 'from', 'free', 'variable'].map((k) => [k, null])) });
  it('fixed and from lines count quantity × price; free 0; non-eligible excluded; variable → null', () => {
    expect(suggestEligibleAmount([{ serviceId: 'fixed', quantity: 2 }, { serviceId: 'from', quantity: 1 }, { serviceId: 'free', quantity: 1 }, { serviceId: 'other', quantity: 1 }], prices, v)).toBe(90000);
    expect(suggestEligibleAmount([{ serviceId: 'fixed', quantity: 1 }, { serviceId: 'variable', quantity: 1 }], prices, v)).toBeNull();
    expect(suggestEligibleAmount([{ serviceId: 'other', quantity: 1 }], prices, v)).toBe(0);
  });
  it('classification: equal → suggested; none → entered_no_suggestion; lower/higher → override', () => {
    expect(classifyAmountEntry(1000, 1000)).toEqual({ source: 'suggested', increased: false });
    expect(classifyAmountEntry(null, 1000)).toEqual({ source: 'entered_no_suggestion', increased: false });
    expect(classifyAmountEntry(1000, 900)).toEqual({ source: 'override', increased: false });
    expect(classifyAmountEntry(1000, 1100)).toEqual({ source: 'override', increased: true });
    expect(classifyAmountEntry(1000, 1100, 1000)).toEqual({ error: 'exceeds_total' });
  });
  it('review flags', () => {
    const pa = rules('v', { earningModel: 'per_amount', pointsPerVisit: null, amountUnitMinor: 1000, pointsPerAmountUnit: 1, maxPointsPerVisit: 100, amountReviewThresholdMinor: 300000, requiredPoints: 200 });
    expect(reviewFlags(pa, { eligibleAmountMinor: 300000, increased: true }, true, true)).toEqual(['above_review_threshold', 'amount_increased', 'capped', 'cooldown_overridden']);
    expect(reviewFlags(pa, { eligibleAmountMinor: 299999, increased: false }, false, false)).toEqual([]);
  });
  it('partial refund points use the visit’s own rules, including the cap', () => {
    const pa = rules('v', { earningModel: 'per_amount', pointsPerVisit: null, amountUnitMinor: 1000, pointsPerAmountUnit: 1, maxPointsPerVisit: 400, requiredPoints: 200 });
    expect(partialRefundPoints(pa, 145500, 0, 10000, 145, 0)).toBe(10);
    // Capped visit: 600 TND → 400 points; refunding 100 TND still leaves 500 → 400: nothing to remove.
    expect(partialRefundPoints(pa, 600000, 0, 100000, 400, 0)).toBe(0);
    expect(partialRefundPoints(pa, 600000, 100000, 200000, 400, 0)).toBe(100);
  });
});

describe('§11.15 worked examples (pure model)', () => {
  it('A. car wash, per visit', () => {
    const m = new LoyaltyModel(rules('v1', { requiredPoints: 8, minMinutesBetweenVisits: 120, rewardValidityDays: 60, reward: { type: 'free_service', serviceId: 'ext', name: 'Exterior wash', description: null } }));
    const washes: string[] = [];
    for (let i = 0; i < 9; i++) {
      m.advance(180);
      expect(m.visit(lines('wash'))).toBe(1);
      washes.push(m.visits.at(-1)!.id);
    }
    // 1. washes 1–8 completed cycle #1 (R1); 2. wash 9 → 1/8.
    expect(m.liveCycles().map((c) => [c.sequenceNo, c.status, c.earnedPoints])).toEqual([[1, 'completed', 8], [2, 'active', 1]]);
    const r1 = m.rewards[0]!;
    // 3. void wash 3 → case B: R1 cancelled, the 8 remaining washes replay, R1′ issued at wash 9's time.
    expect(m.void(washes[2]!)).toBe('B');
    expect(r1.status).toBe('cancelled');
    expect(m.liveCycles().map((c) => [c.sequenceNo, c.status, c.earnedPoints])).toEqual([[1, 'completed', 8], [2, 'active', 0]]);
    const r1b = m.rewards.find((r) => r.status === 'available')!;
    expect(r1b.issuedAt).toEqual(m.visits[8]!.at);
    // 4. R1′ redeemed → settled. 5. void wash 5 → case C needs acknowledgement; progress unchanged.
    expect(m.settle(r1b.id, 'redeem')).toBe('OK');
    expect(m.void(washes[4]!)).toBe('NEEDS_ACK');
    expect(m.void(washes[4]!, true)).toBe('C');
    expect(m.progress()).toEqual({ earned: 0, required: 8, available: 0 });
    expect(m.violations()).toEqual([]);
  });

  it('B. spa, per amount', () => {
    const m = new LoyaltyModel(
      rules('v1', { earningModel: 'per_amount', pointsPerVisit: null, amountUnitMinor: 1000, pointsPerAmountUnit: 1, maxPointsPerVisit: 400, requiredPoints: 200, reward: { type: 'discount_amount', amountMinor: 20000, name: '20 TND off', description: null } }),
    );
    expect(m.visit(lines('facial'), 145500)).toBe(145);
    m.advance(60);
    expect(m.visit(lines('massage'), 310000)).toBe(310);
    const big = m.visits[1]!.id;
    // 55 completes #1, 200 completes #2, 55 into #3; earn entries equal the visit's points.
    expect(m.entries.filter((e) => e.visitId === big).map((e) => e.points)).toEqual([55, 200, 55]);
    expect(m.rewards.filter((r) => r.status === 'available')).toHaveLength(2);
    // 3. void the 310 TND visit → B; both rewards cancelled; 145/200, no reward.
    expect(m.void(big)).toBe('B');
    expect(m.rewards.filter((r) => r.status === 'available')).toHaveLength(0);
    expect(m.progress()).toEqual({ earned: 145, required: 200, available: 0 });
    // 4. partial refund of 10 TND on visit 1 → 10 points → 135/200.
    expect(m.partialRefund(m.visits[0]!.id, 10000)).toBe(10);
    expect(m.progress().earned).toBe(135);
    expect(m.violations()).toEqual([]);
  });

  it('a void after a partial refund drops the refund with the visit (ADR 0009)', () => {
    const m = new LoyaltyModel(rules('v1', { earningModel: 'per_amount', pointsPerVisit: null, amountUnitMinor: 1000, pointsPerAmountUnit: 1, maxPointsPerVisit: 400, requiredPoints: 200 }));
    m.visit(lines('a'), 50000);
    m.visit(lines('a'), 30000);
    expect(m.partialRefund(m.visits[0]!.id, 20000)).toBe(20);
    expect(m.progress().earned).toBe(60);
    expect(m.void(m.visits[0]!.id)).toBe('B');
    expect(m.progress().earned).toBe(30);
    expect(m.violations()).toEqual([]);
  });

  it('a correction that no longer fits after a void is dropped, never pushed below 0', () => {
    const m = new LoyaltyModel(rules('v1', { requiredPoints: 10 }));
    for (let i = 0; i < 5; i++) m.visit(lines('a'));
    expect(m.adjust(-4)).toBe(true);
    expect(m.progress().earned).toBe(1);
    // The reversal still fits (1 − 1 = 0): case A.
    expect(m.void(m.visits[0]!.id)).toBe('A');
    expect(m.progress().earned).toBe(0);
    // It no longer fits: recalculation; the −4 correction cannot apply to the 3 remaining points and is
    // dropped (net 0, I6), which the void response and audit report to the owner.
    expect(m.void(m.visits[1]!.id)).toBe('B');
    expect(m.progress().earned).toBe(3);
    expect(m.violations()).toEqual([]);
  });
});

// ───────────────────────────── §26.3 property tests (pure model) ─────────────────────────────

const SERVICES = ['s1', 's2', 's3', 's4'];

const configArb = (id: string) =>
  fc
    .record({
      model: fc.constantFrom('per_visit', 'per_service', 'per_amount'),
      required: fc.integer({ min: 1, max: 30 }),
      ppv: fc.integer({ min: 1, max: 5 }),
      eligible: fc.subarray(SERVICES, { minLength: 1 }),
      servicePoints: fc.array(fc.integer({ min: 1, max: 6 }), { minLength: 4, maxLength: 4 }),
      capFactor: fc.integer({ min: 1, max: 10 }),
      unit: fc.constantFrom(500, 1000, 5000),
      validity: fc.option(fc.integer({ min: 1, max: 30 }), { nil: null }),
      cooldown: fc.constantFrom(0, 0, 60, 240),
    })
    .map((c): VersionRules => {
      const cap = Math.max(1, c.required * c.capFactor);
      const sp = new Map(c.eligible.map((s) => [s, c.model === 'per_service' ? c.servicePoints[SERVICES.indexOf(s)]! : null] as const));
      return rules(id, {
        earningModel: c.model as VersionRules['earningModel'],
        pointsPerVisit: c.model === 'per_visit' ? c.ppv : null,
        amountUnitMinor: c.model === 'per_amount' ? c.unit : null,
        pointsPerAmountUnit: c.model === 'per_amount' ? c.ppv : null,
        maxPointsPerVisit: c.model === 'per_visit' ? null : cap,
        allServicesEligible: false,
        servicePoints: sp,
        requiredPoints: c.required,
        rewardValidityDays: c.validity,
        minMinutesBetweenVisits: c.cooldown,
      });
    });

type Cmd =
  | { t: 'visit'; lines: string[]; amount: number; minutes: number; override: boolean }
  | { t: 'void'; pick: number; ack: boolean }
  | { t: 'redeem' | 'cancel'; pick: number }
  | { t: 'adjust'; points: number }
  | { t: 'refund'; pick: number; amount: number }
  | { t: 'rules'; seed: number }
  | { t: 'pause' }
  | { t: 'days'; days: number };

const cmdArb: fc.Arbitrary<Cmd> = fc.oneof(
  { weight: 8, arbitrary: fc.record({ t: fc.constant('visit' as const), lines: fc.subarray(SERVICES, { minLength: 1 }), amount: fc.integer({ min: 0, max: 60_000 }), minutes: fc.integer({ min: 0, max: 300 }), override: fc.boolean() }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('void' as const), pick: fc.nat(), ack: fc.boolean() }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constantFrom('redeem' as const, 'cancel' as const), pick: fc.nat() }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant('adjust' as const), points: fc.integer({ min: -6, max: 12 }).filter((n) => n !== 0) }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant('refund' as const), pick: fc.nat(), amount: fc.integer({ min: 1, max: 30_000 }) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('rules' as const), seed: fc.nat() }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('pause' as const) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('days' as const), days: fc.integer({ min: 1, max: 20 }) }) },
);

function run(first: VersionRules, cmds: Cmd[], alt: VersionRules[]): LoyaltyModel {
  const m = new LoyaltyModel(first);
  let ruleN = 0;
  for (const c of cmds) {
    switch (c.t) {
      case 'visit':
        m.advance(c.minutes);
        m.visit(c.lines.map((s) => ({ serviceId: s, quantity: 1 })), c.amount, c.override);
        break;
      case 'void':
        if (m.visits.length) m.void(m.visits[c.pick % m.visits.length]!.id, c.ack);
        break;
      case 'redeem':
      case 'cancel':
        if (m.rewards.length) m.settle(m.rewards[c.pick % m.rewards.length]!.id, c.t);
        break;
      case 'adjust':
        m.adjust(c.points);
        break;
      case 'refund':
        if (m.visits.length) m.partialRefund(m.visits[c.pick % m.visits.length]!.id, c.amount);
        break;
      case 'rules': {
        const next = alt[c.seed % alt.length]!;
        m.changeRules({ ...next, id: `rules-${++ruleN}` });
        break;
      }
      case 'pause':
        m.programActive = !m.programActive;
        break;
      case 'days':
        m.advance(c.days * 1440);
        m.expire();
        break;
    }
    const v = m.violations();
    if (v.length) throw new Error(`${c.t}: ${JSON.stringify(v)}`);
  }
  return m;
}

/** §26.3 budgets: 300 runs per PR, 10,000 in the nightly CI job (PROPERTY_BUDGET=nightly). */
const NIGHTLY = process.env.PROPERTY_BUDGET === 'nightly';

describe('§26.3 property tests: random programs and command sequences (pure model)', () => {
  it('invariants I1–I12 hold after every step, for every earning model', () => {
    fc.assert(
      fc.property(configArb('v1'), fc.array(configArb('alt'), { minLength: 1, maxLength: 3 }), fc.array(cmdArb, { minLength: 1, maxLength: 200 }), (first, alt, cmds) => {
        run(first, cmds, alt);
      }),
      { numRuns: NIGHTLY ? 10_000 : 300 },
    );
  }, NIGHTLY ? 3_600_000 : 60_000);

  it('replays are deterministic: the same commands give the same state', () => {
    fc.assert(
      fc.property(configArb('v1'), fc.array(configArb('alt'), { minLength: 1, maxLength: 2 }), fc.array(cmdArb, { minLength: 1, maxLength: 80 }), (first, alt, cmds) => {
        const a = run(first, cmds, alt);
        const b = run(first, cmds, alt);
        expect(b.cycles).toEqual(a.cycles);
        expect(b.entries).toEqual(a.entries);
        expect(b.rewards).toEqual(a.rewards);
      }),
      { numRuns: 100 },
    );
  });
});
