/**
 * In-memory loyalty model for one customer (§26.3 "against the pure model"). It drives the SAME
 * engine functions as the services and applies their plans to plain arrays, so every command the
 * API supports can be checked for invariants I1–I12 without a database.
 */
import {
  activeCycle,
  checkInvariants,
  classifyVoid,
  cooldownUntil,
  isSettled,
  partialRefundPoints,
  planDebit,
  planEarn,
  planRecalculation,
  planReversal,
  pointsForVisit,
  type Cycle,
  type EngineContext,
  type Entry,
  type Plan,
  type Reward,
  type VersionRules,
  type VisitFactState,
  type VisitLine,
  type Violation,
} from '../../src/modules/loyalty/engine.js';

export interface ModelVisit extends VisitFactState {
  at: Date;
  versionId: string | null;
}

export class LoyaltyModel {
  readonly versions = new Map<string, VersionRules>();
  currentVersionId: string;
  programActive = true;
  cycles: Cycle[] = [];
  entries: Entry[] = [];
  rewards: Reward[] = [];
  visits: ModelVisit[] = [];
  now: Date;
  /** Settled cycles frozen when they settled (I12). */
  private settledSnapshots = new Map<string, string>();
  private n = 0;
  readonly ctx: EngineContext;

  constructor(first: VersionRules, start = new Date('2027-01-01T08:00:00Z')) {
    this.versions.set(first.id, first);
    this.currentVersionId = first.id;
    this.now = start;
    this.ctx = { ids: () => `id-${String(++this.n).padStart(6, '0')}`, versions: this.versions };
  }

  get current(): VersionRules {
    return this.versions.get(this.currentVersionId)!;
  }

  private state() {
    return { cycles: this.cycles, entries: this.entries, rewards: this.rewards };
  }

  apply(plan: Plan): void {
    for (const u of plan.cyclesUpdated) {
      const i = this.cycles.findIndex((c) => c.id === u.id);
      this.cycles[i] = { ...u };
    }
    this.cycles.push(...plan.cyclesInserted.map((c) => ({ ...c })));
    this.entries.push(...plan.entries);
    for (const id of plan.rewardsCancelled) {
      const r = this.rewards.find((x) => x.id === id)!;
      r.status = 'cancelled';
      r.cancelKind = 'recalculation';
    }
    this.rewards.push(...plan.rewardsInserted.map((r) => ({ ...r })));
  }

  advance(minutes: number): void {
    this.now = new Date(this.now.getTime() + minutes * 60_000);
  }

  changeRules(v: VersionRules): void {
    this.versions.set(v.id, v);
    this.currentVersionId = v.id;
  }

  /** T1. Returns the points earned, or a rejection code. */
  visit(lines: VisitLine[], eligibleAmountMinor: number | null = null, cooldownOverride = false): number | 'COOLDOWN' | 'AMOUNT_REQUIRED' {
    const active = activeCycle(this.state());
    const rules = this.versions.get(active?.versionId ?? this.currentVersionId)!;
    const r = pointsForVisit(this.programActive, rules, { lines, eligibleAmountMinor: rules.earningModel === 'per_amount' ? eligibleAmountMinor : null });
    if ('error' in r) return 'AMOUNT_REQUIRED';
    if (r.points > 0) {
      const last = this.visits.filter((v) => v.status === 'confirmed' && v.points > 0).at(-1)?.at ?? null;
      const until = cooldownUntil(last, this.current);
      if (until && until > this.now && !cooldownOverride) return 'COOLDOWN';
    }
    const id = this.ctx.ids();
    this.visits.push({ id, points: r.points, status: 'confirmed', voidEffect: null, eligibleAmountMinor: rules.earningModel === 'per_amount' ? eligibleAmountMinor : null, at: this.now, versionId: rules.id });
    this.apply(planEarn(this.ctx, this.state(), r.points, this.now, { visitId: id }, { id: this.current.id, requiredPoints: this.current.requiredPoints }));
    return r.points;
  }

  /** T3. */
  void(visitId: string, acknowledgeSettled = false): 'NC' | 'A' | 'B' | 'C' | 'NEEDS_ACK' | 'ALREADY' {
    const v = this.visits.find((x) => x.id === visitId)!;
    if (v.status === 'voided') return 'ALREADY';
    const k = classifyVoid(this.state(), v);
    if (k.case === 'C' && !acknowledgeSettled) return 'NEEDS_ACK';
    v.status = 'voided';
    v.voidEffect = { NC: 'no_points', A: 'reversed', B: 'recalculated', C: 'written_off_settled' }[k.case] as ModelVisit['voidEffect'];
    if (k.case === 'A') this.apply(planReversal(this.ctx, this.state(), v, this.now));
    if (k.case === 'B') {
      const { plan } = planRecalculation(this.ctx, this.state(), v, k.tailFrom!, this.now, { id: this.current.id, requiredPoints: this.current.requiredPoints });
      this.apply(plan);
    }
    return k.case;
  }

  /** T4 (goodwill / migration / correction). */
  adjust(points: number, kind: 'goodwill' | 'correction' | 'migration' = points > 0 ? 'goodwill' : 'correction'): boolean {
    const adjustment = { groupId: this.ctx.ids(), kind, reason: 'model adjustment', relatedVisitId: null, refundAmountMinor: null };
    if (points > 0) {
      this.apply(planEarn(this.ctx, this.state(), points, this.now, { adjustment }, { id: this.current.id, requiredPoints: this.current.requiredPoints }));
      return true;
    }
    const plan = planDebit(this.ctx, this.state(), -points, this.now, adjustment);
    if ('error' in plan) return false;
    this.apply(plan);
    return true;
  }

  /** Partial refund (§11.16 #5) on a confirmed per-amount visit. Returns the points removed or a rejection. */
  partialRefund(visitId: string, refund: number): number | 'EXCEEDS_AMOUNT' | 'EXCEEDS_PROGRESS' | 'NOT_APPLICABLE' {
    const v = this.visits.find((x) => x.id === visitId)!;
    const rules = v.versionId ? this.versions.get(v.versionId)! : null;
    if (v.status !== 'confirmed' || !rules || rules.earningModel !== 'per_amount' || v.eligibleAmountMinor === null) return 'NOT_APPLICABLE';
    const prior = this.entries.filter((e) => e.type === 'manual_adjustment' && e.adjustment?.kind === 'partial_refund' && e.adjustment.relatedVisitId === v.id);
    const soFar = prior.reduce((s, e) => s + (e.adjustment!.refundAmountMinor ?? 0), 0);
    if (soFar + refund > v.eligibleAmountMinor) return 'EXCEEDS_AMOUNT';
    const removed = prior.reduce((s, e) => s - e.points, 0);
    const points = partialRefundPoints(rules, v.eligibleAmountMinor, soFar, refund, v.points, removed);
    if (points === 0) return 0;
    const plan = planDebit(this.ctx, this.state(), points, this.now, { groupId: this.ctx.ids(), kind: 'partial_refund', reason: 'partial refund', relatedVisitId: v.id, refundAmountMinor: refund });
    if ('error' in plan) return 'EXCEEDS_PROGRESS';
    this.apply(plan);
    return points;
  }

  /** T2: redeem or cancel an available reward; expired rewards are marked expired instead. */
  settle(rewardId: string, how: 'redeem' | 'cancel'): 'OK' | 'EXPIRED' | 'NOT_AVAILABLE' {
    const r = this.rewards.find((x) => x.id === rewardId)!;
    if (r.status !== 'available') return 'NOT_AVAILABLE';
    if (how === 'redeem' && r.expiresAt && r.expiresAt <= this.now) {
      r.status = 'expired';
      this.freezeSettled();
      return 'EXPIRED';
    }
    r.status = how === 'redeem' ? 'redeemed' : 'cancelled';
    if (how === 'cancel') r.cancelKind = 'staff';
    this.freezeSettled();
    return 'OK';
  }

  /** T7 expiry job. */
  expire(): number {
    let n = 0;
    for (const r of this.rewards) {
      if (r.status === 'available' && r.expiresAt && r.expiresAt <= this.now) {
        r.status = 'expired';
        n++;
      }
    }
    this.freezeSettled();
    return n;
  }

  private snapshot(c: Cycle): string {
    const e = this.entries.filter((x) => x.cycleId === c.id).map((x) => `${x.id}:${x.points}`);
    const r = this.rewards.find((x) => x.cycleId === c.id)!;
    return JSON.stringify([c.status, c.earnedPoints, e, r.id, r.status]);
  }

  private freezeSettled(): void {
    for (const c of this.cycles) if (isSettled(c, this.rewards) && !this.settledSnapshots.has(c.id)) this.settledSnapshots.set(c.id, this.snapshot(c));
  }

  violations(): Violation[] {
    this.freezeSettled();
    const v = checkInvariants({ cycles: this.cycles, entries: this.entries, rewards: this.rewards }, this.visits);
    for (const [id, snap] of this.settledSnapshots) {
      const c = this.cycles.find((x) => x.id === id)!;
      if (this.snapshot(c) !== snap) v.push({ invariant: 'I12', detail: `settled cycle ${c.sequenceNo} changed` });
    }
    return v;
  }

  progress() {
    const a = activeCycle(this.state());
    return { earned: a?.earnedPoints ?? 0, required: a?.requiredPoints ?? this.current.requiredPoints, available: this.rewards.filter((r) => r.status === 'available').length };
  }

  liveCycles() {
    return this.cycles.filter((c) => c.status !== 'superseded').sort((a, b) => a.sequenceNo - b.sequenceNo);
  }
}

/** Builds VersionRules with defaults (tests only). */
export function rules(id: string, over: Partial<VersionRules> = {}): VersionRules {
  return {
    id,
    earningModel: 'per_visit',
    pointsPerVisit: 1,
    amountUnitMinor: null,
    pointsPerAmountUnit: null,
    maxPointsPerVisit: null,
    amountReviewThresholdMinor: null,
    allServicesEligible: true,
    servicePoints: new Map(),
    requiredPoints: 8,
    minMinutesBetweenVisits: 0,
    rewardValidityDays: 60,
    reward: { type: 'custom', name: 'Reward', description: null },
    ...over,
  };
}
