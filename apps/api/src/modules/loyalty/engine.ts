/**
 * Loyalty engine (plan §11.6): pure, deterministic, no I/O and no category knowledge. Every point
 * movement is planned here as rows to write; the services only load one customer's state under
 * the customer mutex, call the engine, and persist the returned plan. The property tests run the
 * same functions against an in-memory model (§26.3).
 *
 * All amounts are integer millimes in safe-integer range; no floating point touches money.
 */
import type { EarningModel, ReviewFlag, RewardType } from '@lp/contracts';

// ───────────────────────────── rules ─────────────────────────────

export type RewardDefinition =
  | { type: 'free_service'; serviceId: string; name: string; description: string | null }
  | { type: 'discount_percent'; discountBp: number; name: string; description: string | null }
  | { type: 'discount_amount'; amountMinor: number; name: string; description: string | null }
  | { type: 'custom'; name: string; description: string | null };

export interface VersionRules {
  id: string;
  earningModel: EarningModel;
  pointsPerVisit: number | null;
  amountUnitMinor: number | null;
  pointsPerAmountUnit: number | null;
  maxPointsPerVisit: number | null;
  amountReviewThresholdMinor: number | null;
  allServicesEligible: boolean;
  /** Eligible service → points (per_service) or null (eligibility only). */
  servicePoints: ReadonlyMap<string, number | null>;
  requiredPoints: number;
  minMinutesBetweenVisits: number;
  rewardValidityDays: number | null;
  reward: RewardDefinition;
}

export interface VisitLine {
  serviceId: string;
  quantity: number;
}

export interface ServicePrice {
  id: string;
  priceType: 'fixed' | 'from' | 'variable' | 'free';
  priceMinor: number | null;
}

export const isEligible = (v: VersionRules, serviceId: string) => v.allServicesEligible || v.servicePoints.has(serviceId);

/** floor(amount ÷ unit) × points per unit, then the cap (§11.4). */
export function pointsFromAmount(v: VersionRules, amountMinor: number): { points: number; capped: boolean } {
  const raw = Math.floor(amountMinor / (v.amountUnitMinor ?? 1)) * (v.pointsPerAmountUnit ?? 0);
  return capPoints(v, raw);
}

function capPoints(v: VersionRules, raw: number): { points: number; capped: boolean } {
  if (v.maxPointsPerVisit !== null && raw > v.maxPointsPerVisit) return { points: v.maxPointsPerVisit, capped: true };
  return { points: raw, capped: false };
}

export interface PointsResult {
  points: number;
  capped: boolean;
  lines: { serviceId: string; eligible: boolean; points: number }[];
}

/** Points a visit earns under `v` (§11.4). A paused program earns 0 but keeps line eligibility. */
export function pointsForVisit(
  programActive: boolean,
  v: VersionRules,
  input: { lines: VisitLine[]; eligibleAmountMinor?: number | null | undefined },
): PointsResult | { error: 'AMOUNT_REQUIRED' } {
  const lines = input.lines.map((l) => {
    const eligible = isEligible(v, l.serviceId);
    const per = v.earningModel === 'per_service' && eligible ? (v.servicePoints.get(l.serviceId) ?? 0) * l.quantity : 0;
    return { serviceId: l.serviceId, eligible, points: per };
  });
  if (v.earningModel === 'per_amount' && (input.eligibleAmountMinor === undefined || input.eligibleAmountMinor === null)) {
    return { error: 'AMOUNT_REQUIRED' };
  }
  const anyEligible = lines.some((l) => l.eligible);
  if (!programActive || !anyEligible) return { points: 0, capped: false, lines: lines.map((l) => ({ ...l, points: programActive ? l.points : 0 })) };
  switch (v.earningModel) {
    case 'per_visit':
      return { points: v.pointsPerVisit ?? 0, capped: false, lines };
    case 'per_service':
      return { ...capPoints(v, lines.reduce((s, l) => s + l.points, 0)), lines };
    case 'per_amount':
      return { ...pointsFromAmount(v, input.eligibleAmountMinor!), lines };
  }
}

/** Cooldown end under the CURRENT version (§11.3 rule 6); null when disabled or never visited. */
export function cooldownUntil(lastEarningAt: Date | null, current: VersionRules): Date | null {
  if (!lastEarningAt || current.minMinutesBetweenVisits === 0) return null;
  return new Date(lastEarningAt.getTime() + current.minMinutesBetweenVisits * 60_000);
}

/**
 * Suggested eligible amount (§11.16 #1): fixed and "from" lines count quantity × price, free lines 0,
 * non-eligible lines 0; one eligible variable-price line makes a suggestion impossible (null).
 */
export function suggestEligibleAmount(lines: VisitLine[], services: ReadonlyMap<string, ServicePrice>, v: VersionRules): number | null {
  let total = 0;
  for (const l of lines) {
    if (!isEligible(v, l.serviceId)) continue;
    const s = services.get(l.serviceId);
    if (!s) return null;
    if (s.priceType === 'variable') return null;
    if (s.priceType === 'free') continue;
    total += l.quantity * (s.priceMinor ?? 0);
  }
  return total;
}

export type AmountClassification = { source: 'suggested' | 'entered_no_suggestion' | 'override'; increased: boolean };

/** §11.16 #2: classify the declared eligible amount against the server's suggestion. */
export function classifyAmountEntry(suggested: number | null, entered: number, total?: number | null): AmountClassification | { error: 'exceeds_total' } {
  if (total !== undefined && total !== null && entered > total) return { error: 'exceeds_total' };
  if (suggested === null) return { source: 'entered_no_suggestion', increased: false };
  if (entered === suggested) return { source: 'suggested', increased: false };
  return { source: 'override', increased: entered > suggested };
}

/** §11.16 #4: flags raised for after-the-fact review (points are still awarded, DEC-36). */
export function reviewFlags(
  v: VersionRules,
  amount: { eligibleAmountMinor: number; increased: boolean } | null,
  capped: boolean,
  cooldownOverridden: boolean,
): ReviewFlag[] {
  const flags: ReviewFlag[] = [];
  if (amount && v.earningModel === 'per_amount' && v.amountReviewThresholdMinor !== null && amount.eligibleAmountMinor >= v.amountReviewThresholdMinor) {
    flags.push('above_review_threshold');
  }
  if (amount?.increased) flags.push('amount_increased');
  if (capped) flags.push('capped');
  if (cooldownOverridden) flags.push('cooldown_overridden');
  return flags;
}

/**
 * Points removed by a partial refund (§11.16 #5) with the visit's OWN rules:
 * P(E) − P(E − refundedSoFar − refund) − alreadyRemoved, bounded by what the visit still holds.
 */
export function partialRefundPoints(v: VersionRules, eligible: number, refundedSoFar: number, refund: number, visitPoints: number, alreadyRemoved: number): number {
  const p = (x: number) => pointsFromAmount(v, Math.max(0, x)).points;
  const raw = p(eligible) - p(eligible - refundedSoFar - refund) - alreadyRemoved;
  return Math.max(0, Math.min(raw, visitPoints - alreadyRemoved));
}

// ───────────────────────────── state ─────────────────────────────

export type CycleStatus = 'active' | 'completed' | 'superseded';
export interface Cycle {
  id: string;
  sequenceNo: number;
  versionId: string;
  requiredPoints: number;
  earnedPoints: number;
  status: CycleStatus;
  startedAt: Date;
  completedAt: Date | null;
  replacesCycleId: string | null;
}

export type EntryType = 'visit_earn' | 'visit_reversal' | 'manual_adjustment' | 'recalc_reversal' | 'recalc_rebook';
export interface AdjustmentInfo {
  groupId: string;
  kind: 'goodwill' | 'correction' | 'migration' | 'partial_refund';
  reason: string;
  relatedVisitId: string | null;
  refundAmountMinor: number | null;
}
export interface Entry {
  id: string;
  cycleId: string;
  type: EntryType;
  points: number;
  visitId: string | null;
  sourceAdjustmentId: string | null;
  originEntryId: string | null;
  adjustment: AdjustmentInfo | null;
  recalculationId: string | null;
  effectiveAt: Date;
}

export type RewardStatus = 'available' | 'redeemed' | 'expired' | 'cancelled';
export interface Reward {
  id: string;
  cycleId: string;
  versionId: string;
  definition: RewardDefinition;
  status: RewardStatus;
  issuedAt: Date;
  expiresAt: Date | null;
  cancelKind: 'staff' | 'recalculation' | null;
  issuedByRecalculationId: string | null;
}

/** One customer's loyalty state for one program: live cycles, their entries and rewards. */
export interface CustomerState {
  cycles: Cycle[];
  entries: Entry[];
  rewards: Reward[];
}

export interface NewCycleVersion {
  id: string;
  requiredPoints: number;
}

export interface Plan {
  cyclesInserted: Cycle[];
  cyclesUpdated: Cycle[];
  /** Ids of cycles superseded by `recalculation` (their row in cyclesUpdated has status 'superseded'). */
  entries: Entry[];
  rewardsInserted: Reward[];
  rewardsCancelled: string[];
  recalculation: { id: string; cyclesSuperseded: number; rewardsCancelled: number; rewardsIssued: number } | null;
}

const emptyPlan = (): Plan => ({ cyclesInserted: [], cyclesUpdated: [], entries: [], rewardsInserted: [], rewardsCancelled: [], recalculation: null });

const live = (s: CustomerState) => s.cycles.filter((c) => c.status !== 'superseded').sort((a, b) => a.sequenceNo - b.sequenceNo);
export const activeCycle = (s: CustomerState) => s.cycles.find((c) => c.status === 'active') ?? null;

/** Settled cycle (§11.1): completed and its reward redeemed, expired or cancelled by staff. */
export function isSettled(c: Cycle, rewards: Reward[]): boolean {
  if (c.status !== 'completed') return false;
  const r = rewards.find((x) => x.cycleId === c.id);
  return !!r && (r.status === 'redeemed' || r.status === 'expired' || (r.status === 'cancelled' && r.cancelKind === 'staff'));
}

/** The typed reward snapshot for a completed cycle (§11.3 rule 5). */
export function rewardFor(id: string, cycle: Cycle, v: VersionRules, completedAt: Date): Reward {
  return {
    id,
    cycleId: cycle.id,
    versionId: v.id,
    definition: v.reward,
    status: 'available',
    issuedAt: completedAt,
    expiresAt: v.rewardValidityDays === null ? null : new Date(completedAt.getTime() + v.rewardValidityDays * 86_400_000),
    cancelKind: null,
    issuedByRecalculationId: null,
  };
}

export interface EngineContext {
  ids: () => string;
  /** Rules of every version a cycle can point at (immutable). */
  versions: ReadonlyMap<string, VersionRules>;
}

type Source =
  | { kind: 'visit'; visitId: string; type: 'visit_earn' }
  | { kind: 'adjustment'; adjustment: AdjustmentInfo }
  | { kind: 'rebook'; visitId: string | null; sourceAdjustmentId: string | null; originEntryId: string; recalculationId: string };

/**
 * Allocates positive points from the active cycle onward (§11.3 rules 2–5): fills the active cycle,
 * completes it exactly at the threshold, issues its reward, opens the next cycle with the CURRENT
 * version and overflows into it. Always leaves exactly one active cycle.
 */
function allocate(
  ctx: EngineContext,
  cycles: Cycle[],
  plan: Plan,
  points: number,
  at: Date,
  source: Source,
  next: () => NewCycleVersion,
  onReward?: (r: Reward) => void,
): void {
  let cur = cycles.find((c) => c.status === 'active');
  const open = (startedAt: Date, replaces: string | null = null): Cycle => {
    const nv = next();
    const seq = Math.max(0, ...cycles.filter((c) => c.status !== 'superseded').map((c) => c.sequenceNo)) + 1;
    const c: Cycle = { id: ctx.ids(), sequenceNo: seq, versionId: nv.id, requiredPoints: nv.requiredPoints, earnedPoints: 0, status: 'active', startedAt, completedAt: null, replacesCycleId: replaces };
    cycles.push(c);
    plan.cyclesInserted.push(c);
    return c;
  };
  if (!cur) cur = open(at);
  let remaining = points;
  const groupId = source.kind === 'adjustment' ? source.adjustment.groupId : null;
  while (remaining > 0) {
    const take = Math.min(cur.requiredPoints - cur.earnedPoints, remaining);
    remaining -= take;
    cur.earnedPoints += take;
    plan.entries.push({
      id: ctx.ids(),
      cycleId: cur.id,
      type: source.kind === 'visit' ? 'visit_earn' : source.kind === 'adjustment' ? 'manual_adjustment' : 'recalc_rebook',
      points: take,
      visitId: source.kind === 'adjustment' ? null : source.visitId,
      sourceAdjustmentId: source.kind === 'rebook' ? source.sourceAdjustmentId : null,
      originEntryId: source.kind === 'rebook' ? source.originEntryId : null,
      adjustment: source.kind === 'adjustment' ? { ...source.adjustment, groupId: groupId! } : null,
      recalculationId: source.kind === 'rebook' ? source.recalculationId : null,
      effectiveAt: at,
    });
    if (cur.earnedPoints === cur.requiredPoints) {
      cur.status = 'completed';
      cur.completedAt = at;
      const rules = ctx.versions.get(cur.versionId);
      if (!rules) throw new Error(`unknown version ${cur.versionId}`);
      const reward = rewardFor(ctx.ids(), cur, rules, at);
      onReward?.(reward);
      plan.rewardsInserted.push(reward);
      cur = open(at);
    }
  }
  touch(plan, cycles);
}

/** Records the final state of every pre-existing cycle that changed (inserted ones are already final). */
function touch(plan: Plan, cycles: Cycle[]) {
  const inserted = new Set(plan.cyclesInserted.map((c) => c.id));
  for (const c of cycles) {
    if (inserted.has(c.id)) continue;
    const i = plan.cyclesUpdated.findIndex((u) => u.id === c.id);
    if (i >= 0) plan.cyclesUpdated[i] = c;
    else plan.cyclesUpdated.push(c);
  }
}

const clone = (s: CustomerState): Cycle[] => live(s).map((c) => ({ ...c }));

/** Only the cycles whose values actually changed are written. */
function pruneUnchanged(plan: Plan, before: CustomerState): Plan {
  const old = new Map(before.cycles.map((c) => [c.id, c]));
  plan.cyclesUpdated = plan.cyclesUpdated.filter((c) => {
    const o = old.get(c.id);
    return !o || o.earnedPoints !== c.earnedPoints || o.status !== c.status;
  });
  return plan;
}

/** T1 / T4 positive: book `points` for a visit or a positive adjustment. */
export function planEarn(ctx: EngineContext, state: CustomerState, points: number, at: Date, source: { visitId: string } | { adjustment: AdjustmentInfo }, current: NewCycleVersion): Plan {
  const plan = emptyPlan();
  if (points <= 0) return plan;
  const cycles = clone(state);
  allocate(ctx, cycles, plan, points, at, 'visitId' in source ? { kind: 'visit', visitId: source.visitId, type: 'visit_earn' } : { kind: 'adjustment', adjustment: source.adjustment }, () => current);
  return pruneUnchanged(plan, state);
}

/** T4 negative (and partial refunds): only the active cycle, never below 0 (§11.10). */
export function planDebit(ctx: EngineContext, state: CustomerState, points: number, at: Date, adjustment: AdjustmentInfo): Plan | { error: 'exceeds_progress'; available: number } {
  const active = activeCycle(state);
  const available = active?.earnedPoints ?? 0;
  if (!active || points > available) return { error: 'exceeds_progress', available };
  const plan = emptyPlan();
  plan.cyclesUpdated.push({ ...active, earnedPoints: active.earnedPoints - points });
  plan.entries.push({
    id: ctx.ids(),
    cycleId: active.id,
    type: 'manual_adjustment',
    points: -points,
    visitId: null,
    sourceAdjustmentId: null,
    originEntryId: null,
    adjustment,
    recalculationId: null,
    effectiveAt: at,
  });
  return plan;
}

// ───────────────────────────── void (T3) ─────────────────────────────

export type VoidCase = 'NC' | 'A' | 'B' | 'C';

export interface VoidVisit {
  id: string;
  points: number;
}

/** Net points per cycle of one source in `entries`. */
function netByCycle(entries: Entry[], match: (e: Entry) => boolean): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of entries) if (match(e)) m.set(e.cycleId, (m.get(e.cycleId) ?? 0) + e.points);
  return m;
}

const isRefundOf = (visitId: string) => (e: Entry) =>
  (e.type === 'manual_adjustment' && e.adjustment?.kind === 'partial_refund' && e.adjustment.relatedVisitId === visitId) || false;

export interface VoidClassification {
  case: VoidCase;
  /** First tail sequence number (B and C). */
  tailFrom: number | null;
  settledRewardIds: string[];
  touchedCycleIds: string[];
}

/**
 * §11.9 classification over LIVE cycles. Touched = cycles holding a positive balance from the visit;
 * the tail also starts at any cycle holding one of the visit's partial refunds (they are dropped with
 * it). A: only the active cycle is touched, there are no refunds and the reversal keeps it ≥ 0.
 * C: a settled cycle exists from the earliest touched one onward. B: otherwise (recalculation).
 */
export function classifyVoid(state: CustomerState, visit: VoidVisit): VoidClassification {
  if (visit.points === 0) return { case: 'NC', tailFrom: null, settledRewardIds: [], touchedCycleIds: [] };
  const cycles = live(state);
  const liveIds = new Set(cycles.map((c) => c.id));
  const entries = state.entries.filter((e) => liveIds.has(e.cycleId));
  const byVisit = netByCycle(entries, (e) => e.visitId === visit.id);
  const touched = cycles.filter((c) => (byVisit.get(c.id) ?? 0) > 0);
  // The refund's own entry may sit in a cycle superseded earlier; its live trace is then a rebook.
  const refundIds = new Set(state.entries.filter(isRefundOf(visit.id)).map((e) => e.id));
  const refundNet = netByCycle(entries, (e) => (e.type === 'manual_adjustment' && refundIds.has(e.id)) || (e.sourceAdjustmentId !== null && refundIds.has(e.sourceAdjustmentId)));
  const refundCycles = cycles.filter((c) => (refundNet.get(c.id) ?? 0) !== 0);
  const involved = [...touched, ...refundCycles];
  if (involved.length === 0) return { case: 'A', tailFrom: null, settledRewardIds: [], touchedCycleIds: [] };
  const tailFrom = Math.min(...involved.map((c) => c.sequenceNo));
  const tail = cycles.filter((c) => c.sequenceNo >= tailFrom);
  const settled = tail.filter((c) => isSettled(c, state.rewards));
  const touchedCycleIds = touched.map((c) => c.id);
  if (settled.length) {
    return { case: 'C', tailFrom, settledRewardIds: settled.map((c) => state.rewards.find((r) => r.cycleId === c.id)!.id), touchedCycleIds };
  }
  const active = activeCycle(state);
  const onlyActive = active !== null && involved.every((c) => c.id === active.id);
  if (onlyActive && refundCycles.length === 0 && active.earnedPoints - (byVisit.get(active.id) ?? 0) >= 0) {
    return { case: 'A', tailFrom, settledRewardIds: [], touchedCycleIds };
  }
  return { case: 'B', tailFrom, settledRewardIds: [], touchedCycleIds };
}

/** Case A: reverse each positive entry of the visit in the active cycle. */
export function planReversal(ctx: EngineContext, state: CustomerState, visit: VoidVisit, at: Date): Plan {
  const plan = emptyPlan();
  const active = activeCycle(state);
  if (!active) return plan;
  const mine = state.entries.filter((e) => e.cycleId === active.id && e.visitId === visit.id && e.points > 0);
  let removed = 0;
  for (const e of mine) {
    plan.entries.push({ id: ctx.ids(), cycleId: active.id, type: 'visit_reversal', points: -e.points, visitId: visit.id, sourceAdjustmentId: null, originEntryId: e.id, adjustment: null, recalculationId: null, effectiveAt: at });
    removed += e.points;
  }
  if (removed) plan.cyclesUpdated.push({ ...active, earnedPoints: active.earnedPoints - removed });
  return plan;
}

/** A replayable fact of the tail: one source's net points at its original time (§11.9 step 5). */
export interface Fact {
  key: string;
  visitId: string | null;
  sourceAdjustmentId: string | null;
  originEntryId: string;
  points: number;
  at: Date;
}

export interface ReplayResult {
  cycles: Cycle[];
  allocations: { fact: Fact; cycleId: string; points: number }[];
  rewards: Reward[];
  dropped: Fact[];
}

/**
 * Re-allocates facts into rebuilt cycles (§11.6 replayTail). Rebuilt cycle k uses the version of the
 * k-th superseded cycle, then `fallback`. Positive facts overflow as usual; a negative fact applies to
 * the then-active rebuilt cycle when it fits, otherwise it is dropped (its net becomes 0, I6).
 */
export function replayTail(
  ctx: EngineContext,
  facts: Fact[],
  versions: NewCycleVersion[],
  fallback: NewCycleVersion,
  firstSequenceNo: number,
  firstStartedAt: Date,
  replaces: string[],
): ReplayResult {
  const sorted = [...facts].sort((a, b) => a.at.getTime() - b.at.getTime() || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const cycles: Cycle[] = [];
  const rewards: Reward[] = [];
  const allocations: ReplayResult['allocations'] = [];
  const dropped: Fact[] = [];
  const open = (startedAt: Date): Cycle => {
    const k = cycles.length;
    const v = versions[k] ?? fallback;
    const c: Cycle = { id: ctx.ids(), sequenceNo: firstSequenceNo + k, versionId: v.id, requiredPoints: v.requiredPoints, earnedPoints: 0, status: 'active', startedAt, completedAt: null, replacesCycleId: replaces[k] ?? null };
    cycles.push(c);
    return c;
  };
  let cur = open(firstStartedAt);
  for (const f of sorted) {
    if (f.points < 0) {
      if (cur.earnedPoints + f.points < 0) {
        dropped.push(f);
        continue;
      }
      cur.earnedPoints += f.points;
      allocations.push({ fact: f, cycleId: cur.id, points: f.points });
      continue;
    }
    let remaining = f.points;
    while (remaining > 0) {
      const take = Math.min(cur.requiredPoints - cur.earnedPoints, remaining);
      remaining -= take;
      cur.earnedPoints += take;
      allocations.push({ fact: f, cycleId: cur.id, points: take });
      if (cur.earnedPoints === cur.requiredPoints) {
        cur.status = 'completed';
        cur.completedAt = f.at;
        const rules = ctx.versions.get(cur.versionId);
        if (!rules) throw new Error(`unknown version ${cur.versionId}`);
        rewards.push(rewardFor(ctx.ids(), cur, rules, f.at));
        cur = open(f.at);
      }
    }
  }
  return { cycles, allocations, rewards, dropped };
}

/**
 * Case B (§11.9): reverse the voided visit in the tail, drop its partial refunds, reverse every other
 * source's net balance per tail cycle, supersede the tail, cancel its available rewards, then replay
 * the remaining sources into rebuilt cycles. Rewards past expiry at `now` are issued as expired.
 */
export function planRecalculation(
  ctx: EngineContext,
  state: CustomerState,
  visit: VoidVisit,
  tailFrom: number,
  now: Date,
  current: NewCycleVersion,
): { plan: Plan; dropped: Fact[] } {
  const plan = emptyPlan();
  const recalcId = ctx.ids();
  const tail = live(state).filter((c) => c.sequenceNo >= tailFrom);
  const tailIds = new Set(tail.map((c) => c.id));
  const entries = state.entries.filter((e) => tailIds.has(e.cycleId));

  // Source of every tail entry: the visit it belongs to, or the original adjustment entry.
  const sourceKey = (e: Entry) =>
    e.visitId !== null ? `v:${e.visitId}` : e.sourceAdjustmentId !== null ? `a:${e.sourceAdjustmentId}` : `a:${e.id}`;
  const refundKeys = new Set(state.entries.filter(isRefundOf(visit.id)).map((e) => `a:${e.id}`));
  const voidKey = `v:${visit.id}`;

  // 2. Reverse the voided visit's positive entries in the tail.
  for (const e of entries.filter((x) => sourceKey(x) === voidKey && x.points > 0)) {
    const reversed = entries.some((r) => r.originEntryId === e.id && (r.type === 'visit_reversal' || r.type === 'recalc_reversal'));
    if (reversed) continue;
    plan.entries.push({ id: ctx.ids(), cycleId: e.cycleId, type: 'visit_reversal', points: -e.points, visitId: visit.id, sourceAdjustmentId: null, originEntryId: e.id, adjustment: null, recalculationId: null, effectiveAt: now });
  }

  // 4. Reverse every other source's net per tail cycle (origin = its booking entry in that cycle).
  const facts = new Map<string, Fact>();
  for (const c of tail) {
    const inCycle = entries.filter((e) => e.cycleId === c.id);
    const keys = [...new Set(inCycle.map(sourceKey))].filter((k) => k !== voidKey);
    for (const key of keys) {
      const mine = inCycle.filter((e) => sourceKey(e) === key);
      const net = mine.reduce((s, e) => s + e.points, 0);
      if (net === 0) continue;
      const booking = mine.find((e) => e.type !== 'visit_reversal' && e.type !== 'recalc_reversal' && Math.sign(e.points) === Math.sign(net))!;
      plan.entries.push({
        id: ctx.ids(),
        cycleId: c.id,
        type: 'recalc_reversal',
        points: -net,
        visitId: booking.visitId,
        sourceAdjustmentId: booking.visitId !== null ? null : (booking.sourceAdjustmentId ?? booking.id),
        originEntryId: booking.id,
        adjustment: null,
        recalculationId: recalcId,
        effectiveAt: now,
      });
      if (refundKeys.has(key)) continue; // partial refunds of the voided visit are not replayed
      const at = new Date(Math.min(...mine.map((e) => e.effectiveAt.getTime())));
      const f = facts.get(key);
      if (f) {
        f.points += net;
        if (at < f.at) f.at = at;
      } else {
        facts.set(key, { key, visitId: booking.visitId, sourceAdjustmentId: booking.visitId !== null ? null : (booking.sourceAdjustmentId ?? booking.id), originEntryId: booking.id, points: net, at });
      }
    }
  }

  // Supersede the tail and cancel its available rewards.
  for (const c of tail) plan.cyclesUpdated.push({ ...c, earnedPoints: 0, status: 'superseded' });
  const cancelled = state.rewards.filter((r) => tailIds.has(r.cycleId) && r.status === 'available');
  plan.rewardsCancelled = cancelled.map((r) => r.id);

  // 5. Replay.
  const replay = replayTail(
    ctx,
    [...facts.values()].filter((f) => f.points !== 0),
    tail.map((c) => ({ id: c.versionId, requiredPoints: c.requiredPoints })),
    current,
    tail[0]!.sequenceNo,
    tail[0]!.startedAt,
    tail.map((c) => c.id),
  );
  for (const a of replay.allocations) {
    plan.entries.push({
      id: ctx.ids(),
      cycleId: a.cycleId,
      type: 'recalc_rebook',
      points: a.points,
      visitId: a.fact.visitId,
      sourceAdjustmentId: a.fact.sourceAdjustmentId,
      originEntryId: a.fact.originEntryId,
      adjustment: null,
      recalculationId: recalcId,
      effectiveAt: a.fact.at,
    });
  }
  plan.cyclesInserted = replay.cycles;
  plan.rewardsInserted = replay.rewards.map((r) =>
    r.expiresAt !== null && r.expiresAt <= now ? { ...r, status: 'expired' as const, issuedByRecalculationId: recalcId } : { ...r, issuedByRecalculationId: recalcId },
  );
  plan.recalculation = { id: recalcId, cyclesSuperseded: tail.length, rewardsCancelled: cancelled.length, rewardsIssued: replay.rewards.length };
  return { plan, dropped: replay.dropped };
}

// ───────────────────────────── invariants ─────────────────────────────

export interface VisitFactState {
  id: string;
  points: number;
  status: 'confirmed' | 'voided';
  voidEffect: 'no_points' | 'reversed' | 'recalculated' | 'written_off_settled' | null;
  eligibleAmountMinor: number | null;
}

export interface Violation {
  invariant: string;
  detail: string;
}

/**
 * I1–I10 (§11.5) over a customer snapshot that includes ALL cycles (superseded too), entries,
 * rewards and visits. Used by the property tests and by nightly reconciliation.
 */
export function checkInvariants(s: CustomerState & { allEntries?: Entry[] }, visits: VisitFactState[]): Violation[] {
  const v: Violation[] = [];
  const entries = s.allEntries ?? s.entries;
  for (const c of s.cycles) {
    const sum = entries.filter((e) => e.cycleId === c.id).reduce((a, e) => a + e.points, 0);
    if (sum !== c.earnedPoints) v.push({ invariant: 'I1', detail: `cycle ${c.sequenceNo} earned ${c.earnedPoints} ledger ${sum}` });
    if (c.status === 'active' && !(c.earnedPoints >= 0 && c.earnedPoints < c.requiredPoints)) v.push({ invariant: 'I4', detail: `active cycle ${c.sequenceNo}` });
    if (c.status === 'completed' && c.earnedPoints !== c.requiredPoints) v.push({ invariant: 'I4', detail: `completed cycle ${c.sequenceNo}` });
    if (c.status === 'superseded' && c.earnedPoints !== 0) v.push({ invariant: 'I4', detail: `superseded cycle ${c.sequenceNo}` });
    const rs = s.rewards.filter((r) => r.cycleId === c.id);
    if (c.status === 'completed' && rs.length !== 1) v.push({ invariant: 'I3', detail: `completed cycle ${c.sequenceNo} has ${rs.length} rewards` });
    if (rs.length > 1) v.push({ invariant: 'I3', detail: `cycle ${c.sequenceNo} has ${rs.length} rewards` });
    if (c.status === 'superseded') {
      for (const r of rs) if (r.status === 'available' || (r.status === 'cancelled' && r.cancelKind !== 'recalculation')) v.push({ invariant: 'I8', detail: `reward ${r.id} of superseded cycle is ${r.status}` });
    }
  }
  if (s.cycles.filter((c) => c.status === 'active').length > 1) v.push({ invariant: 'I2', detail: 'more than one active cycle' });
  const seqs = live(s).map((c) => c.sequenceNo);
  if (seqs.some((n, i) => n !== i + 1)) v.push({ invariant: 'I10', detail: `live sequence ${seqs.join(',')}` });
  for (const visit of visits) {
    const sum = entries.filter((e) => e.visitId === visit.id).reduce((a, e) => a + e.points, 0);
    const expected = visit.status === 'confirmed' || visit.voidEffect === 'written_off_settled' ? visit.points : 0;
    if (sum !== expected) v.push({ invariant: 'I5', detail: `visit ${visit.id} ledger ${sum} expected ${expected}` });
  }
  for (const e of entries.filter((x) => x.type === 'manual_adjustment')) {
    const net = e.points + entries.filter((x) => x.sourceAdjustmentId === e.id).reduce((a, x) => a + x.points, 0);
    if (net !== 0 && net !== e.points) v.push({ invariant: 'I6', detail: `adjustment ${e.id} net ${net} of ${e.points}` });
  }
  return v;
}

export type { EarningModel, ReviewFlag, RewardType };
