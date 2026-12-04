import fc from 'fast-check';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { clock } from '../../src/core/db/clock.js';
import { expireDueRewards } from '../../src/modules/loyalty/index.js';
import type { VersionRules } from '../../src/modules/loyalty/engine.js';
import { LoyaltyModel, rules as modelRules } from '../unit/loyalty-model.js';
import { call, tenantApp, type TestApp } from './helpers.js';
import { addCustomer, invariants, loyaltyBusiness, post, progressOf, setPerAmountFlag, visit, type Biz } from './loyalty-helpers.js';

/**
 * §26.3 "against the real services and database": the same random command sequences run through the
 * HTTP API and through the in-memory model. After every step the database must equal the model
 * (progress, reward statuses, visit points) and the database invariants must hold. 50 runs of up to 40
 * commands per PR; the nightly CI job (PROPERTY_BUDGET=nightly) runs 1,000 of up to 200 commands.
 */
const NIGHTLY = process.env.PROPERTY_BUDGET === 'nightly';
let t: TestApp;
beforeAll(async () => {
  t = tenantApp();
  await setPerAmountFlag(true);
});
afterEach(() => clock.setOverride(null));
afterAll(async () => {
  await setPerAmountFlag(false);
  await t.handle.close();
});

const SERVICES = [
  { name: 'S1', priceType: 'fixed' as const, priceMinor: 12000 },
  { name: 'S2', priceType: 'from' as const, priceMinor: 30000 },
  { name: 'S3', priceType: 'variable' as const },
  { name: 'S4', priceType: 'free' as const },
];

interface Config {
  model: 'per_visit' | 'per_service' | 'per_amount';
  required: number;
  ppv: number;
  eligible: number[];
  points: number[];
  capFactor: number;
  validity: number | null;
  cooldown: number;
}

const configArb: fc.Arbitrary<Config> = fc.record({
  model: fc.constantFrom('per_visit', 'per_service', 'per_amount'),
  required: fc.integer({ min: 2, max: 12 }),
  ppv: fc.integer({ min: 1, max: 3 }),
  eligible: fc.subarray([0, 1, 2, 3], { minLength: 1 }),
  points: fc.array(fc.integer({ min: 1, max: 4 }), { minLength: 4, maxLength: 4 }),
  capFactor: fc.integer({ min: 1, max: 4 }),
  validity: fc.option(fc.integer({ min: 1, max: 10 }), { nil: null }),
  cooldown: fc.constantFrom(0, 0, 60),
});

/** The same configuration as an API body and as model rules. */
function build(c: Config, ids: string[], versionId: string): { body: Record<string, unknown>; rules: VersionRules } {
  const cap = c.required * c.capFactor;
  const eligibleIds = c.eligible.map((i) => ids[i]!);
  const body: Record<string, unknown> = {
    earningModel: c.model,
    requiredPoints: c.required,
    unitLabelSingular: 'point',
    unitLabelPlural: 'points',
    allServicesEligible: false,
    eligibleServices: eligibleIds.map((serviceId, k) => (c.model === 'per_service' ? { serviceId, points: c.points[c.eligible[k]!] } : { serviceId })),
    reward: { type: 'custom', name: 'Reward' },
    rewardValidityDays: c.validity,
    minMinutesBetweenVisits: c.cooldown,
    ...(c.model === 'per_visit' ? { pointsPerVisit: c.ppv } : {}),
    ...(c.model === 'per_service' ? { maxPointsPerVisit: cap } : {}),
    ...(c.model === 'per_amount' ? { amountUnitMinor: 5000, pointsPerAmountUnit: c.ppv, maxPointsPerVisit: cap } : {}),
  };
  const rules = modelRules(versionId, {
    earningModel: c.model,
    pointsPerVisit: c.model === 'per_visit' ? c.ppv : null,
    amountUnitMinor: c.model === 'per_amount' ? 5000 : null,
    pointsPerAmountUnit: c.model === 'per_amount' ? c.ppv : null,
    maxPointsPerVisit: c.model === 'per_visit' ? null : cap,
    allServicesEligible: false,
    servicePoints: new Map(eligibleIds.map((id, k) => [id, c.model === 'per_service' ? c.points[c.eligible[k]!]! : null])),
    requiredPoints: c.required,
    minMinutesBetweenVisits: c.cooldown,
    rewardValidityDays: c.validity,
  });
  return { body, rules };
}

type Cmd =
  | { t: 'visit'; lines: number[]; amount: number; minutes: number; override: boolean }
  | { t: 'void'; pick: number; ack: boolean }
  | { t: 'redeem' | 'cancel'; pick: number }
  | { t: 'adjust'; points: number }
  | { t: 'refund'; pick: number; amount: number }
  | { t: 'rules'; config: Config }
  | { t: 'pause' }
  | { t: 'days'; days: number };

const cmdArb: fc.Arbitrary<Cmd> = fc.oneof(
  { weight: 8, arbitrary: fc.record({ t: fc.constant('visit' as const), lines: fc.subarray([0, 1, 2, 3], { minLength: 1 }), amount: fc.integer({ min: 0, max: 40 }).map((n) => n * 2500), minutes: fc.integer({ min: 0, max: 120 }), override: fc.boolean() }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('void' as const), pick: fc.nat(), ack: fc.boolean() }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constantFrom('redeem' as const, 'cancel' as const), pick: fc.nat() }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant('adjust' as const), points: fc.integer({ min: -3, max: 3 }).filter((n) => n !== 0) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('refund' as const), pick: fc.nat(), amount: fc.integer({ min: 1, max: 8 }).map((n) => n * 2500) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('rules' as const), config: configArb }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('pause' as const) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('days' as const), days: fc.integer({ min: 1, max: 6 }) }) },
);

/** Available rewards in a deterministic order shared by model and database: issue time, then cycle. */
const sortRewards = <R extends { issuedAt: string | Date; seq: number }>(rs: R[]) => [...rs].sort((a, b) => new Date(a.issuedAt).getTime() - new Date(b.issuedAt).getTime() || a.seq - b.seq);

async function runSequence(first: Config, cmds: Cmd[]) {
  const svc = SERVICES.map((s) => ({ ...s }));
  const b: Biz = await loyaltyBusiness(t, { services: svc });
  const ids = SERVICES.map((s) => b.services[s.name]!);
  let built = build(first, ids, 'v1');
  expect((await call(t.app, 'put', `/api/v1/t/${b.slug}/loyalty/program`, b.u).send(built.body)).status).toBe(200);
  expect((await call(t.app, 'post', `/api/v1/t/${b.slug}/loyalty/program/activate`, b.u)).status).toBe(200);
  const c = await addCustomer(t, b);
  const start = new Date();
  const m = new LoyaltyModel(built.rules, start);
  clock.setOverride(start);
  const dbVisits: string[] = [];
  let rulesN = 1;

  const check = async (label: string) => {
    const p = await progressOf(t, b, c);
    const seqOf = new Map(p.cycles.map((x) => [x.id, x.sequenceNo]));
    const dbRewards = p.rewards.map((r) => ({ ...r, seq: seqOf.get(r.cycleId) ?? 0 }));
    const mSeq = new Map(m.cycles.map((x) => [x.id, x.sequenceNo]));
    const modelRewards = m.rewards.map((r) => ({ status: r.status, issuedAt: r.issuedAt, seq: mSeq.get(r.cycleId)! }));
    expect({ label, earned: p.progress?.earnedPoints ?? 0, statuses: sortRewards(dbRewards).map((r) => r.status).sort() }).toEqual({
      label,
      earned: m.progress().earned,
      statuses: sortRewards(modelRewards).map((r) => r.status).sort(),
    });
    expect(await invariants(t, b.tenantId, c), label).toEqual([]);
  };

  for (const [i, cmd] of cmds.entries()) {
    const label = `#${i} ${cmd.t}`;
    switch (cmd.t) {
      case 'visit': {
        m.advance(cmd.minutes);
        clock.setOverride(m.now);
        const lines = cmd.lines.map((k) => ({ serviceId: ids[k]!, quantity: 1 }));
        // Which rules apply is decided BEFORE the visit (it may complete the cycle and open one under new rules).
        const perAmount = m.versions.get(m.cycles.find((x) => x.status === 'active')?.versionId ?? m.currentVersionId)!.earningModel === 'per_amount';
        const expected = m.visit(lines, cmd.amount, cmd.override);
        const res = await visit(t, b, c, {
          lines,
          ...(perAmount || expected === 'AMOUNT_REQUIRED' ? { eligibleAmountMinor: cmd.amount, amountOverrideReason: 'property test amount' } : {}),
          ...(cmd.override ? { cooldownOverride: { reason: 'property test' } } : {}),
        });
        if (expected === 'COOLDOWN') expect(res.body.code, label).toBe('LOYALTY_COOLDOWN_ACTIVE');
        else {
          expect(res.status, `${label} ${JSON.stringify(res.body)}`).toBe(201);
          expect(res.body.pointsEarned, label).toBe(expected);
          dbVisits.push(res.body.visit.id);
        }
        break;
      }
      case 'void': {
        if (!m.visits.length) continue;
        const k = cmd.pick % m.visits.length;
        const expected = m.void(m.visits[k]!.id, cmd.ack);
        const res = await post(t, b, `/visits/${dbVisits[k]}/void`, { reason: 'property void', acknowledgeSettled: cmd.ack });
        if (expected === 'ALREADY') expect(res.body.code, label).toBe('VISIT_ALREADY_VOIDED');
        else if (expected === 'NEEDS_ACK') expect(res.body.code, label).toBe('VOID_AFFECTS_SETTLED_CYCLE');
        else expect(res.body.effect, `${label} ${JSON.stringify(res.body)}`).toBe({ NC: 'no_points', A: 'reversed', B: 'recalculated', C: 'written_off_settled' }[expected]);
        break;
      }
      case 'redeem':
      case 'cancel': {
        const mSeq = new Map(m.cycles.map((x) => [x.id, x.sequenceNo]));
        const avail = sortRewards(m.rewards.filter((r) => r.status === 'available').map((r) => ({ r, issuedAt: r.issuedAt, seq: mSeq.get(r.cycleId)! })));
        if (!avail.length) continue;
        const target = avail[cmd.pick % avail.length]!;
        const p = await progressOf(t, b, c);
        const seqOf = new Map(p.cycles.map((x) => [x.id, x.sequenceNo]));
        const dbAvail = sortRewards(p.rewards.filter((r) => r.status === 'available').map((r) => ({ ...r, seq: seqOf.get(r.cycleId) ?? 0 })));
        const dbTarget = dbAvail[cmd.pick % avail.length]!;
        const expected = m.settle(target.r.id, cmd.t);
        const res = cmd.t === 'redeem' ? await post(t, b, `/rewards/${dbTarget.id}/redeem`, { branchId: b.branchId }) : await post(t, b, `/rewards/${dbTarget.id}/cancel`, { reason: 'property cancel' });
        expect(res.status, label).toBe(expected === 'OK' ? 200 : 410);
        break;
      }
      case 'adjust': {
        const rules = m.versions.get(m.cycles.find((x) => x.status === 'active')?.versionId ?? m.currentVersionId)!;
        const reauthAbove = rules.earningModel === 'per_visit' ? 3 * (rules.pointsPerVisit ?? 1) : Math.floor(rules.requiredPoints / 10);
        if (Math.abs(cmd.points) > rules.requiredPoints || Math.abs(cmd.points) > reauthAbove) continue;
        const okModel = m.adjust(cmd.points);
        const res = await post(t, b, `/customers/${c}/loyalty-adjustments`, { points: cmd.points, kind: cmd.points > 0 ? 'goodwill' : 'correction', reason: 'property adjustment' });
        expect(res.status, `${label} ${JSON.stringify(res.body)}`).toBe(okModel ? 201 : 409);
        break;
      }
      case 'refund': {
        if (!m.visits.length) continue;
        const k = cmd.pick % m.visits.length;
        const expected = m.partialRefund(m.visits[k]!.id, cmd.amount);
        const res = await post(t, b, `/visits/${dbVisits[k]}/partial-refund`, { refundAmountMinor: cmd.amount, reason: 'property partial refund' });
        if (typeof expected === 'number' && expected > 0) expect(res.body.pointsRemoved, label).toBe(expected);
        else if (expected === 'EXCEEDS_AMOUNT') expect(res.body.code, label).toBe('REFUND_EXCEEDS_AMOUNT');
        else if (expected === 'EXCEEDS_PROGRESS') expect(res.body.code, label).toBe('ADJUSTMENT_EXCEEDS_PROGRESS');
        else expect(['REFUND_NOT_APPLICABLE', 'VISIT_ALREADY_VOIDED'], label).toContain(res.body.code);
        break;
      }
      case 'rules': {
        built = build(cmd.config, ids, `v${++rulesN}`);
        const res = await call(t.app, 'put', `/api/v1/t/${b.slug}/loyalty/program`, b.u).send(built.body);
        expect(res.status, label).toBe(200);
        // The model needs the database's version id so the comparison by cycle stays aligned.
        m.changeRules({ ...built.rules, id: res.body.version.id });
        break;
      }
      case 'pause': {
        const to = m.programActive ? 'pause' : 'activate';
        m.programActive = !m.programActive;
        expect((await call(t.app, 'post', `/api/v1/t/${b.slug}/loyalty/program/${to}`, b.u)).status, label).toBe(200);
        break;
      }
      case 'days': {
        m.advance(cmd.days * 1440);
        clock.setOverride(m.now);
        m.expire();
        await expireDueRewards(t.handle.db, m.now);
        break;
      }
    }
    await check(label);
  }
}

describe('§26.3 property tests against the API and PostgreSQL', () => {
  it('random programs and command sequences: database = model, invariants hold after every step', async () => {
    await fc.assert(
      fc.asyncProperty(configArb, fc.array(cmdArb, { minLength: 5, maxLength: NIGHTLY ? 200 : 40 }), async (first, cmds) => {
        await runSequence(first, cmds);
      }),
      { numRuns: NIGHTLY ? 1_000 : 50, endOnFailure: true },
    );
  }, NIGHTLY ? 4 * 3_600_000 : 600_000);
});
