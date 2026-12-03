import type { Selectable, Transaction } from 'kysely';
import type { Database, LoyaltyLedgerEntriesTable, LoyaltyProgramVersionsTable } from '../../core/db/schema.js';
import { uuidv7 } from '../../core/ids.js';
import type { Cycle, CustomerState, EngineContext, Entry, Plan, Reward, RewardDefinition, VersionRules } from './engine.js';
import { walletCustomerChanged } from '../../core/events/wallet-signals.js';

/**
 * Database side of the engine: loads version rules and ONE customer's state in the lock order of
 * §10.2 (the caller already holds L2, the customer row), and persists an engine plan in an order
 * that satisfies immediate foreign keys and unique indexes; balances are checked at commit (§9.8).
 */
export type Tx = Transaction<Database>;

const num = (v: string | number | null): number | null => (v === null ? null : Number(v));

export function rulesFromRow(v: Selectable<LoyaltyProgramVersionsTable>, services: { service_id: string; points: number | null }[]): VersionRules {
  const reward: RewardDefinition =
    v.reward_type === 'free_service'
      ? { type: 'free_service', serviceId: v.reward_service_id!, name: v.reward_name, description: v.reward_description }
      : v.reward_type === 'discount_percent'
        ? { type: 'discount_percent', discountBp: v.reward_discount_bp!, name: v.reward_name, description: v.reward_description }
        : v.reward_type === 'discount_amount'
          ? { type: 'discount_amount', amountMinor: Number(v.reward_amount_minor), name: v.reward_name, description: v.reward_description }
          : { type: 'custom', name: v.reward_name, description: v.reward_description };
  return {
    id: v.id,
    earningModel: v.earning_model,
    pointsPerVisit: v.points_per_visit,
    amountUnitMinor: num(v.amount_unit_minor),
    pointsPerAmountUnit: v.points_per_amount_unit,
    maxPointsPerVisit: v.max_points_per_visit,
    amountReviewThresholdMinor: num(v.amount_review_threshold_minor),
    allServicesEligible: v.all_services_eligible,
    servicePoints: new Map(services.map((s) => [s.service_id, s.points])),
    requiredPoints: v.required_points,
    minMinutesBetweenVisits: v.min_minutes_between_visits,
    rewardValidityDays: v.reward_validity_days,
    reward,
  };
}

export interface ProgramVersions {
  rows: Map<string, Selectable<LoyaltyProgramVersionsTable>>;
  rules: Map<string, VersionRules>;
}

/** Every version of the program (versions are immutable and few; visits never lock the program). */
export async function loadVersions(tx: Tx, tenantId: string, programId: string): Promise<ProgramVersions> {
  const rows = await tx.selectFrom('loyalty_program_versions').selectAll().where('tenant_id', '=', tenantId).where('program_id', '=', programId).execute();
  const services = rows.length
    ? await tx
        .selectFrom('loyalty_program_version_services')
        .select(['program_version_id', 'service_id', 'points'])
        .where('tenant_id', '=', tenantId)
        .where('program_version_id', 'in', rows.map((r) => r.id))
        .execute()
    : [];
  return {
    rows: new Map(rows.map((r) => [r.id, r])),
    rules: new Map(rows.map((r) => [r.id, rulesFromRow(r, services.filter((s) => s.program_version_id === r.id))])),
  };
}

export const engineContext = (versions: ProgramVersions): EngineContext => ({ ids: uuidv7, versions: versions.rules });

const toCycle = (c: Selectable<Database['loyalty_cycles']>): Cycle => ({
  id: c.id,
  sequenceNo: c.sequence_no,
  versionId: c.program_version_id,
  requiredPoints: c.required_points,
  earnedPoints: c.earned_points,
  status: c.status,
  startedAt: c.started_at,
  completedAt: c.completed_at,
  replacesCycleId: c.replaces_cycle_id,
});

export const toEntry = (e: Selectable<LoyaltyLedgerEntriesTable>): Entry => ({
  id: e.id,
  cycleId: e.cycle_id,
  type: e.entry_type,
  points: e.points,
  visitId: e.visit_id,
  sourceAdjustmentId: e.source_adjustment_id,
  originEntryId: e.origin_entry_id,
  adjustment:
    e.entry_type === 'manual_adjustment'
      ? { groupId: e.adjustment_group_id!, kind: e.adjustment_kind!, reason: e.reason ?? '', relatedVisitId: e.related_visit_id, refundAmountMinor: num(e.refund_amount_minor) }
      : null,
  recalculationId: e.recalculation_id,
  effectiveAt: e.effective_at,
});

const toReward = (r: Selectable<Database['rewards']>): Reward => ({
  id: r.id,
  cycleId: r.cycle_id,
  versionId: r.program_version_id,
  definition:
    r.reward_type === 'free_service'
      ? { type: 'free_service', serviceId: r.service_id!, name: r.name, description: r.description }
      : r.reward_type === 'discount_percent'
        ? { type: 'discount_percent', discountBp: r.discount_bp!, name: r.name, description: r.description }
        : r.reward_type === 'discount_amount'
          ? { type: 'discount_amount', amountMinor: Number(r.amount_minor), name: r.name, description: r.description }
          : { type: 'custom', name: r.name, description: r.description },
  status: r.status,
  issuedAt: r.issued_at,
  expiresAt: r.expires_at,
  cancelKind: r.cancel_kind,
  issuedByRecalculationId: r.issued_by_recalculation_id,
});

/**
 * L3 (and L5 when `withRewards`): the customer's live cycles in ascending sequence, FOR NO KEY UPDATE.
 * `scope: 'active'` locks only the active cycle (visits, adjustments).
 */
export async function lockCycles(tx: Tx, tenantId: string, customerId: string, programId: string, scope: 'active' | 'live', lock = true): Promise<Cycle[]> {
  let q = tx
    .selectFrom('loyalty_cycles')
    .selectAll()
    .where('tenant_id', '=', tenantId)
    .where('customer_id', '=', customerId)
    .where('program_id', '=', programId);
  q = scope === 'active' ? q.where('status', '=', 'active') : q.where('status', '<>', 'superseded');
  q = q.orderBy('sequence_no');
  const rows = await (lock ? q.forNoKeyUpdate() : q).execute();
  return rows.map(toCycle);
}

/** The next live sequence number when no active cycle exists (opening the first or after a void). */
export async function liveSequenceTail(tx: Tx, tenantId: string, customerId: string, programId: string): Promise<Cycle[]> {
  const rows = await tx
    .selectFrom('loyalty_cycles')
    .selectAll()
    .where('tenant_id', '=', tenantId)
    .where('customer_id', '=', customerId)
    .where('program_id', '=', programId)
    .where('status', '<>', 'superseded')
    .orderBy('sequence_no', 'desc')
    .limit(1)
    .execute();
  return rows.map(toCycle);
}

/**
 * State for a void (§11.9), after the caller locked the live cycles (L3) and the visit (L4): the
 * visit's entries, its partial refunds (wherever they sit) and their rebooks, then every entry and
 * reward (L5, ascending id) of the tail from the earliest cycle involved onward.
 */
export async function loadVoidState(tx: Tx, tenantId: string, visitId: string, cycles: Cycle[], lock = true): Promise<CustomerState> {
  const refunds = await tx
    .selectFrom('loyalty_ledger_entries')
    .selectAll()
    .where('tenant_id', '=', tenantId)
    .where('related_visit_id', '=', visitId)
    .execute();
  const refundIds = refunds.map((r) => r.id);
  const involved = await tx
    .selectFrom('loyalty_ledger_entries')
    .select('cycle_id')
    .where('tenant_id', '=', tenantId)
    .where((eb) => eb.or([eb('visit_id', '=', visitId), ...(refundIds.length ? [eb('source_adjustment_id', 'in', refundIds), eb('id', 'in', refundIds)] : [])]))
    .execute();
  const involvedIds = new Set(involved.map((r) => r.cycle_id));
  const seqs = cycles.filter((c) => involvedIds.has(c.id)).map((c) => c.sequenceNo);
  const from = seqs.length ? Math.min(...seqs) : Number.POSITIVE_INFINITY;
  const tailIds = cycles.filter((c) => c.sequenceNo >= from).map((c) => c.id);
  let entries: Selectable<LoyaltyLedgerEntriesTable>[] = [];
  let rewards: Selectable<Database['rewards']>[] = [];
  if (tailIds.length) {
    entries = await tx.selectFrom('loyalty_ledger_entries').selectAll().where('tenant_id', '=', tenantId).where('cycle_id', 'in', tailIds).execute();
    const rq = tx.selectFrom('rewards').selectAll().where('tenant_id', '=', tenantId).where('cycle_id', 'in', tailIds).orderBy('id');
    rewards = await (lock ? rq.forNoKeyUpdate() : rq).execute();
  }
  const byId = new Map(entries.map((e) => [e.id, e]));
  for (const r of refunds) if (!byId.has(r.id)) byId.set(r.id, r);
  return { cycles, entries: [...byId.values()].map(toEntry), rewards: rewards.map(toReward) };
}

export interface PersistContext {
  tenantId: string;
  customerId: string;
  programId: string;
  now: Date;
  actorMembershipId: string | null;
  currency: string;
  /** Required when the plan carries a recalculation. */
  triggerVisitId?: string;
}

/**
 * Writes a plan: recalculation → cycle updates (supersede/complete first, so the unique "one active"
 * and "live sequence" indexes hold) → new cycles → ledger entries → reward cancellations → rewards.
 */
export async function persistPlan(tx: Tx, p: PersistContext, plan: Plan): Promise<void> {
  await walletCustomerChanged(tx, p.tenantId, p.customerId); // §18.1: passes follow progress and rewards
  const base = { tenant_id: p.tenantId, customer_id: p.customerId, program_id: p.programId };
  const recalcId = plan.recalculation?.id ?? null;
  if (plan.recalculation) {
    if (!p.triggerVisitId || !p.actorMembershipId) throw new Error('recalculation needs a trigger visit and an actor');
    await tx
      .insertInto('loyalty_recalculations')
      .values({
        id: plan.recalculation.id,
        ...base,
        trigger_type: 'visit_void',
        trigger_visit_id: p.triggerVisitId,
        actor_membership_id: p.actorMembershipId,
        cycles_superseded: plan.recalculation.cyclesSuperseded,
        rewards_cancelled: plan.recalculation.rewardsCancelled,
        rewards_issued: plan.recalculation.rewardsIssued,
      })
      .execute();
  }
  for (const c of plan.cyclesUpdated) {
    await tx
      .updateTable('loyalty_cycles')
      .set({
        earned_points: c.earnedPoints,
        status: c.status,
        completed_at: c.completedAt,
        ...(c.status === 'superseded' ? { superseded_at: p.now, superseded_by_recalculation_id: recalcId } : {}),
      })
      .where('tenant_id', '=', p.tenantId)
      .where('id', '=', c.id)
      .execute();
  }
  if (plan.cyclesInserted.length) {
    await tx
      .insertInto('loyalty_cycles')
      .values(
        plan.cyclesInserted.map((c) => ({
          id: c.id,
          ...base,
          program_version_id: c.versionId,
          sequence_no: c.sequenceNo,
          required_points: c.requiredPoints,
          earned_points: c.earnedPoints,
          status: c.status,
          started_at: c.startedAt,
          completed_at: c.completedAt,
          replaces_cycle_id: c.replacesCycleId,
        })),
      )
      .execute();
  }
  if (plan.entries.length) {
    await tx
      .insertInto('loyalty_ledger_entries')
      .values(
        plan.entries.map((e) => ({
          id: e.id,
          ...base,
          cycle_id: e.cycleId,
          entry_type: e.type,
          points: e.points,
          visit_id: e.visitId,
          origin_entry_id: e.originEntryId,
          source_adjustment_id: e.sourceAdjustmentId,
          adjustment_group_id: e.adjustment?.groupId ?? null,
          adjustment_kind: e.adjustment?.kind ?? null,
          related_visit_id: e.adjustment?.relatedVisitId ?? null,
          refund_amount_minor: e.adjustment?.refundAmountMinor ?? null,
          recalculation_id: e.recalculationId,
          reason: e.adjustment?.reason ?? null,
          actor_type: p.actorMembershipId ? ('user' as const) : ('system' as const),
          actor_membership_id: p.actorMembershipId,
          effective_at: e.effectiveAt,
        })),
      )
      .execute();
  }
  if (plan.rewardsCancelled.length) {
    await tx
      .updateTable('rewards')
      .set({
        status: 'cancelled',
        cancelled_at: p.now,
        cancel_kind: 'recalculation',
        cancel_reason: 'Recalculated after visit void',
        cancelled_by_membership_id: p.actorMembershipId,
        cancelled_by_recalculation_id: recalcId,
      })
      .where('tenant_id', '=', p.tenantId)
      .where('id', 'in', plan.rewardsCancelled)
      .where('status', '=', 'available')
      .execute();
  }
  if (plan.rewardsInserted.length) {
    await tx
      .insertInto('rewards')
      .values(
        plan.rewardsInserted.map((r) => {
          const d = r.definition;
          return {
            id: r.id,
            ...base,
            cycle_id: r.cycleId,
            program_version_id: r.versionId,
            reward_type: d.type,
            name: d.name,
            description: d.description,
            service_id: d.type === 'free_service' ? d.serviceId : null,
            discount_bp: d.type === 'discount_percent' ? d.discountBp : null,
            amount_minor: d.type === 'discount_amount' ? d.amountMinor : null,
            currency: d.type === 'discount_amount' ? p.currency : null,
            status: r.status,
            issued_at: r.issuedAt,
            expires_at: r.expiresAt,
            expired_at: r.status === 'expired' ? p.now : null,
            issued_by_recalculation_id: r.issuedByRecalculationId,
          };
        }),
      )
      .execute();
  }
}
