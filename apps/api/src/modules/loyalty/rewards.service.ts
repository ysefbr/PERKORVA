import { type Kysely, type Selectable } from 'kysely';
import { formatReward, ok, rejected, type AppLocale, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import type { Database, RewardsTable } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { idempotent } from '../../core/idempotency/idempotency.js';
import { uuidv7 } from '../../core/ids.js';
import { isOutcome, lockTenant, type TenantContext } from '../../core/tenancy/index.js';
import { planDebit, planEarn } from './engine.js';
import { ensureProgram } from './program.service.js';
import { loyaltyFor } from './progress.js';
import { engineContext, liveSequenceTail, loadVersions, lockCycles, persistPlan, toEntry, type Tx } from './store.js';
import { walletCustomerChanged } from '../../core/events/wallet-signals.js';
import { notifyRewardsIssued } from '../../core/events/notification-signals.js';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

const ctxOf = (t: TenantContext, userId: string) => ({ tenantId: t.tenantId, userId, actorType: 'user' as const });

export function rewardView(r: Selectable<RewardsTable>, locale: AppLocale) {
  const amount = r.amount_minor === null ? null : Number(r.amount_minor);
  return {
    id: r.id,
    customerId: r.customer_id,
    cycleId: r.cycle_id,
    type: r.reward_type,
    name: r.name,
    description: r.description,
    serviceId: r.service_id,
    discountBp: r.discount_bp,
    amountMinor: amount,
    currency: r.currency,
    text: formatReward({ type: r.reward_type, name: r.name, discountBp: r.discount_bp, amountMinor: amount }, locale, r.currency ?? 'TND'),
    status: r.status,
    issuedAt: r.issued_at,
    expiresAt: r.expires_at,
    redeemedAt: r.redeemed_at,
    redeemedBranchId: r.redeemed_branch_id,
    redeemedValueMinor: r.redeemed_value_minor === null ? null : Number(r.redeemed_value_minor),
    expiredAt: r.expired_at,
    cancelledAt: r.cancelled_at,
    cancelKind: r.cancel_kind,
    cancelReason: r.cancel_reason,
  };
}

/** GET /t/{slug}/rewards (customers:read). */
export function listRewards(db: Kysely<Database>, t: TenantContext, userId: string, f: { status?: string | undefined; expiringWithinDays?: number | undefined; customerId?: string | undefined; rewardType?: string | undefined; limit: number }, locale: AppLocale) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    let q = tx.selectFrom('rewards').selectAll().where('tenant_id', '=', t.tenantId);
    if (f.status) q = q.where('status', '=', f.status as never);
    if (f.customerId) q = q.where('customer_id', '=', f.customerId);
    if (f.rewardType) q = q.where('reward_type', '=', f.rewardType as never);
    if (f.expiringWithinDays) q = q.where('status', '=', 'available').where('expires_at', '<=', new Date(now.getTime() + f.expiringWithinDays * 86_400_000));
    const rows = await q.orderBy('issued_at', 'desc').limit(f.limit).execute();
    const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => x !== null))];
    const [customers, branches, members] = rows.length
      ? await Promise.all([
          tx.selectFrom('customers').select(['id', 'first_name', 'last_name', 'status']).where('tenant_id', '=', t.tenantId).where('id', 'in', uniq(rows.map((r) => r.customer_id))).execute(),
          uniq(rows.map((r) => r.redeemed_branch_id)).length ? tx.selectFrom('branches').select(['id', 'name']).where('tenant_id', '=', t.tenantId).where('id', 'in', uniq(rows.map((r) => r.redeemed_branch_id))).execute() : Promise.resolve([]),
          uniq(rows.map((r) => r.redeemed_by_membership_id)).length
            ? tx.selectFrom('v_member_profiles').select(['membership_id', 'display_name']).where('tenant_id', '=', t.tenantId).where('membership_id', 'in', uniq(rows.map((r) => r.redeemed_by_membership_id))).execute()
            : Promise.resolve([]),
        ])
      : [[], [], []];
    return ok({
      items: rows.map((r) => {
        const c = customers.find((x) => x.id === r.customer_id);
        return {
          ...rewardView(r, locale),
          customerName: c && c.status !== 'anonymized' ? [c.first_name, c.last_name].filter(Boolean).join(' ') : null,
          redeemedBranchName: branches.find((b) => b.id === r.redeemed_branch_id)?.name ?? null,
          redeemedByName: members.find((m) => m.membership_id === r.redeemed_by_membership_id)?.display_name ?? null,
        };
      }),
      nextCursor: null,
    });
  });
}

async function branchAllowed(tx: Tx, t: TenantContext, branchId: string): Promise<Outcome<never> | null> {
  const b = await tx.selectFrom('branches').select(['status']).where('tenant_id', '=', t.tenantId).where('id', '=', branchId).executeTakeFirst();
  if (!b) return rejected(404, 'BRANCH_NOT_FOUND');
  if (b.status !== 'active' || (t.branchIds.length > 0 && !t.branchIds.includes(branchId))) return rejected(403, 'BRANCH_NOT_ALLOWED');
  return null;
}

/**
 * POST /t/{slug}/rewards/{id}/redeem (IK): T2 (§11.8, commit-then-reject). An expired reward is
 * marked `expired` and the 410 COMMITS with it, so a replay with the same key answers the same 410.
 */
export async function redeemReward(db: Kysely<Database>, t: TenantContext, userId: string, id: string, key: string, body: { branchId: string; redeemedValueMinor?: number | undefined; note?: string | undefined }, locale: AppLocale, meta: RequestMeta) {
  return withTenantTx(db, ctxOf(t, userId), (tx, now) =>
    idempotent(tx, { tenantId: t.tenantId, key, membershipId: t.membershipId, endpoint: 'POST /t/{slug}/rewards/{id}/redeem', request: { id, ...body } }, async (): Promise<Outcome<unknown>> => {
      const locked = await lockTenant(tx, t.tenantId, 'redeem');
      if (isOutcome(locked)) return locked;
      const r0 = await tx.selectFrom('rewards').select('customer_id').where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
      if (!r0) return rejected(404, 'REWARD_NOT_FOUND');
      const customer = await tx.selectFrom('customers').select('status').where('tenant_id', '=', t.tenantId).where('id', '=', r0.customer_id).forNoKeyUpdate().executeTakeFirstOrThrow(); // L2
      if (customer.status !== 'active') return rejected(409, 'CUSTOMER_INACTIVE', { customerStatus: customer.status });
      const branch = await branchAllowed(tx, t, body.branchId);
      if (branch) return branch;
      const audit = { tenantId: t.tenantId, actorType: 'user' as const, actorUserId: userId, actorMembershipId: t.membershipId, ...meta };
      const r = await tx
        .updateTable('rewards')
        .set({ status: 'redeemed', redeemed_at: now, redeemed_by_membership_id: t.membershipId, redeemed_branch_id: body.branchId, redeemed_value_minor: body.redeemedValueMinor ?? null, redemption_note: body.note ?? null })
        .where('tenant_id', '=', t.tenantId)
        .where('id', '=', id)
        .where('status', '=', 'available')
        .where((eb) => eb.or([eb('expires_at', 'is', null), eb('expires_at', '>', now)]))
        .returningAll()
        .executeTakeFirst(); // L5
      if (r) {
        await walletCustomerChanged(tx, t.tenantId, r.customer_id);
        await recordAudit(tx, { ...audit, action: 'reward.redeemed', targetType: 'reward', targetId: id, metadata: { branchId: body.branchId, redeemedValueMinor: body.redeemedValueMinor ?? null } });
        return ok({ reward: rewardView(r, locale) });
      }
      const cur = await tx.selectFrom('rewards').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).forNoKeyUpdate().executeTakeFirstOrThrow();
      if (cur.status === 'available' && cur.expires_at && cur.expires_at <= now) {
        await tx.updateTable('rewards').set({ status: 'expired', expired_at: now }).where('tenant_id', '=', t.tenantId).where('id', '=', id).where('status', '=', 'available').execute();
        await recordAudit(tx, { ...audit, action: 'reward.expired', targetType: 'reward', targetId: id, metadata: { trigger: 'redemption_attempt' } });
        await walletCustomerChanged(tx, t.tenantId, cur.customer_id);
        return rejected(410, 'REWARD_EXPIRED', { expiresAt: cur.expires_at.toISOString(), expiredAt: now.toISOString() });
      }
      return rejected(409, 'REWARD_NOT_AVAILABLE', { rewardStatus: cur.status });
    }),
  );
}

/** POST /t/{slug}/rewards/{id}/cancel (IK, rewards:cancel): T5 (§11.11). The cycle becomes settled. */
export async function cancelReward(db: Kysely<Database>, t: TenantContext, userId: string, id: string, key: string, reason: string, locale: AppLocale, meta: RequestMeta) {
  return withTenantTx(db, ctxOf(t, userId), (tx, now) =>
    idempotent(tx, { tenantId: t.tenantId, key, membershipId: t.membershipId, endpoint: 'POST /t/{slug}/rewards/{id}/cancel', request: { id, reason } }, async (): Promise<Outcome<unknown>> => {
      const locked = await lockTenant(tx, t.tenantId, 'redeem');
      if (isOutcome(locked)) return locked;
      const r0 = await tx.selectFrom('rewards').select('customer_id').where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
      if (!r0) return rejected(404, 'REWARD_NOT_FOUND');
      await tx.selectFrom('customers').select('id').where('tenant_id', '=', t.tenantId).where('id', '=', r0.customer_id).forNoKeyUpdate().execute(); // L2
      const r = await tx
        .updateTable('rewards')
        .set({ status: 'cancelled', cancelled_at: now, cancel_kind: 'staff', cancel_reason: reason, cancelled_by_membership_id: t.membershipId })
        .where('tenant_id', '=', t.tenantId)
        .where('id', '=', id)
        .where('status', '=', 'available')
        .returningAll()
        .executeTakeFirst();
      if (!r) {
        const cur = await tx.selectFrom('rewards').select('status').where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirstOrThrow();
        return rejected(409, 'REWARD_NOT_AVAILABLE', { rewardStatus: cur.status });
      }
      await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'reward.cancelled', targetType: 'reward', targetId: id, reason, metadata: { kind: 'staff' }, ...meta });
      await walletCustomerChanged(tx, t.tenantId, r.customer_id);
      return ok({ reward: rewardView(r, locale) });
    }),
  );
}

export interface AdjustmentBody {
  points: number;
  kind: 'goodwill' | 'correction' | 'migration';
  reason: string;
  relatedVisitId?: string | undefined;
}

/**
 * POST /t/{slug}/customers/{id}/loyalty-adjustments (IK, loyalty:adjust): T4 (§11.10). Positive
 * points allocate like a visit (may complete cycles); negative ones only reduce the active cycle.
 */
export async function adjustPoints(db: Kysely<Database>, t: TenantContext, userId: string, customerId: string, key: string, body: AdjustmentBody, recentReauth: boolean, locale: AppLocale, meta: RequestMeta) {
  return withTenantTx(db, ctxOf(t, userId), (tx, now) =>
    idempotent(tx, { tenantId: t.tenantId, key, membershipId: t.membershipId, endpoint: 'POST /t/{slug}/customers/{id}/loyalty-adjustments', request: { customerId, ...body } }, async (): Promise<Outcome<unknown>> => {
      const locked = await lockTenant(tx, t.tenantId, 'operate');
      if (isOutcome(locked)) return locked;
      const customer = await tx.selectFrom('customers').select('status').where('tenant_id', '=', t.tenantId).where('id', '=', customerId).forNoKeyUpdate().executeTakeFirst(); // L2
      if (!customer) return rejected(404, 'CUSTOMER_NOT_FOUND');
      if (customer.status !== 'active') return rejected(409, 'CUSTOMER_INACTIVE', { customerStatus: customer.status });
      const program = await ensureProgram(tx, t.tenantId);
      if (!program.current_version_id || program.status === 'draft') return rejected(409, 'PROGRAM_NOT_ACTIVE');
      if (body.relatedVisitId) {
        const v = await tx.selectFrom('visits').select('customer_id').where('tenant_id', '=', t.tenantId).where('id', '=', body.relatedVisitId).executeTakeFirst();
        if (!v || v.customer_id !== customerId) return rejected(404, 'VISIT_NOT_FOUND');
      }
      const versions = await loadVersions(tx, t.tenantId, program.id);
      const active = await lockCycles(tx, t.tenantId, customerId, program.id, 'active'); // L3
      const rules = versions.rules.get(active[0]?.versionId ?? program.current_version_id)!;
      const current = versions.rules.get(program.current_version_id)!;
      const size = Math.abs(body.points);
      if (size > rules.requiredPoints) return rejected(422, 'ADJUSTMENT_TOO_LARGE', { max: rules.requiredPoints });
      const reauthAbove = rules.earningModel === 'per_visit' ? 3 * (rules.pointsPerVisit ?? 1) : Math.floor(rules.requiredPoints / 10);
      if (size > reauthAbove && !recentReauth) return rejected(401, 'REAUTH_REQUIRED');
      const adjustment = { groupId: uuidv7(), kind: body.kind, reason: body.reason, relatedVisitId: body.relatedVisitId ?? null, refundAmountMinor: null };
      const ctx = engineContext(versions);
      const before = active[0]?.earnedPoints ?? 0;
      const tenant = await tx.selectFrom('tenants').select('currency').where('id', '=', t.tenantId).executeTakeFirstOrThrow();
      let plan;
      if (body.points > 0) {
        const cycles = active.length ? active : await liveSequenceTail(tx, t.tenantId, customerId, program.id);
        plan = planEarn(ctx, { cycles, entries: [], rewards: [] }, body.points, now, { adjustment }, { id: current.id, requiredPoints: current.requiredPoints });
      } else {
        const p = planDebit(ctx, { cycles: active, entries: [], rewards: [] }, size, now, adjustment);
        if ('error' in p) return rejected(409, 'ADJUSTMENT_EXCEEDS_PROGRESS', { available: p.available });
        plan = p;
      }
      await persistPlan(tx, { tenantId: t.tenantId, customerId, programId: program.id, now, actorMembershipId: t.membershipId, currency: tenant.currency }, plan);
      const audit = { tenantId: t.tenantId, actorType: 'user' as const, actorUserId: userId, actorMembershipId: t.membershipId, ...meta };
      const loyalty = (await loyaltyFor(tx, t.tenantId, [customerId], locale)).get(customerId)!;
      await recordAudit(tx, {
        ...audit,
        action: 'loyalty.adjusted',
        targetType: 'customer',
        targetId: customerId,
        reason: body.reason,
        metadata: { points: body.points, kind: body.kind, groupId: adjustment.groupId, before, after: loyalty.progress?.earnedPoints ?? 0, rewardsIssued: plan.rewardsInserted.length, relatedVisitId: body.relatedVisitId ?? null },
      });
      for (const r of plan.rewardsInserted) await recordAudit(tx, { ...audit, action: 'reward.issued', targetType: 'reward', targetId: r.id, metadata: { adjustmentGroupId: adjustment.groupId } });
      await notifyRewardsIssued(tx, t.tenantId, plan.rewardsInserted.map((r) => r.id));
      return ok({ entries: plan.entries.map((e) => ({ id: e.id, cycleId: e.cycleId, points: e.points })), rewardsIssued: plan.rewardsInserted.length, progress: loyalty.progress }, 201);
    }),
  );
}

/** GET /t/{slug}/cycles/{id} (customers:read): the cycle, its ledger entries, visits and reward. */
export function getCycle(db: Kysely<Database>, t: TenantContext, userId: string, id: string, locale: AppLocale) {
  return withTenantTx(db, ctxOf(t, userId), async (tx) => {
    const c = await tx.selectFrom('loyalty_cycles').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
    if (!c) return rejected(404, 'CYCLE_NOT_FOUND');
    const entries = await tx.selectFrom('loyalty_ledger_entries').selectAll().where('tenant_id', '=', t.tenantId).where('cycle_id', '=', id).orderBy('created_at').orderBy('id').execute();
    const visitIds = [...new Set(entries.map((e) => e.visit_id).filter((v): v is string => v !== null))];
    const [visits, reward] = await Promise.all([
      visitIds.length ? tx.selectFrom('visits').select(['id', 'occurred_at', 'points', 'status', 'void_effect']).where('tenant_id', '=', t.tenantId).where('id', 'in', visitIds).execute() : [],
      tx.selectFrom('rewards').selectAll().where('tenant_id', '=', t.tenantId).where('cycle_id', '=', id).executeTakeFirst(),
    ]);
    return ok({
      cycle: { id: c.id, sequenceNo: c.sequence_no, status: c.status, earnedPoints: c.earned_points, requiredPoints: c.required_points, startedAt: c.started_at, completedAt: c.completed_at, supersededAt: c.superseded_at, versionId: c.program_version_id },
      ledgerEntries: entries.map((e) => ({ ...toEntry(e), reason: e.reason, createdAt: e.created_at })),
      visits: visits.map((v) => ({ id: v.id, occurredAt: v.occurred_at, points: v.points, status: v.status, voidEffect: v.void_effect })),
      reward: reward ? rewardView(reward, locale) : null,
    });
  });
}

/** GET /t/{slug}/customers/{id}/loyalty: cycles (newest first) and ledger for the profile tabs. */
export function customerLoyalty(db: Kysely<Database>, t: TenantContext, userId: string, customerId: string, locale: AppLocale) {
  return withTenantTx(db, ctxOf(t, userId), async (tx) => {
    const exists = await tx.selectFrom('customers').select('id').where('tenant_id', '=', t.tenantId).where('id', '=', customerId).executeTakeFirst();
    if (!exists) return rejected(404, 'CUSTOMER_NOT_FOUND');
    const [cycles, entries, rewards, loyalty] = await Promise.all([
      tx.selectFrom('loyalty_cycles').selectAll().where('tenant_id', '=', t.tenantId).where('customer_id', '=', customerId).orderBy('created_at', 'desc').execute(),
      tx.selectFrom('loyalty_ledger_entries').selectAll().where('tenant_id', '=', t.tenantId).where('customer_id', '=', customerId).orderBy('created_at', 'desc').orderBy('id', 'desc').limit(200).execute(),
      tx.selectFrom('rewards').selectAll().where('tenant_id', '=', t.tenantId).where('customer_id', '=', customerId).orderBy('issued_at', 'desc').execute(),
      loyaltyFor(tx, t.tenantId, [customerId], locale),
    ]);
    const l = loyalty.get(customerId)!;
    return ok({
      progress: l.progress,
      cycles: cycles.map((c) => ({ id: c.id, sequenceNo: c.sequence_no, status: c.status, earnedPoints: c.earned_points, requiredPoints: c.required_points, startedAt: c.started_at, completedAt: c.completed_at, supersededAt: c.superseded_at, rewardId: rewards.find((r) => r.cycle_id === c.id)?.id ?? null })),
      ledger: entries.map((e) => ({ id: e.id, cycleId: e.cycle_id, type: e.entry_type, points: e.points, visitId: e.visit_id, adjustmentKind: e.adjustment_kind, reason: e.reason, effectiveAt: e.effective_at, createdAt: e.created_at, recalculationId: e.recalculation_id })),
      rewards: rewards.map((r) => rewardView(r, locale)),
    });
  });
}

