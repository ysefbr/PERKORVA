import { sql, type Kysely, type Selectable } from 'kysely';
import { ok, rejected, type AppLocale, type Outcome, type ReviewFlag } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import type { Database, VisitsTable } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { idempotent } from '../../core/idempotency/idempotency.js';
import { uuidv7 } from '../../core/ids.js';
import { isOutcome, lockTenant, type TenantContext } from '../../core/tenancy/index.js';
import { readSettings } from '../tenants/index.js';
import {
  classifyAmountEntry,
  classifyVoid,
  cooldownUntil,
  partialRefundPoints,
  planDebit,
  planEarn,
  planRecalculation,
  planReversal,
  pointsForVisit,
  reviewFlags,
  suggestEligibleAmount,
  type AmountClassification,
  type Plan,
  type PointsResult,
  type ServicePrice,
  type VersionRules,
} from './engine.js';
import { ensureProgram } from './program.service.js';
import { loyaltyFor } from './progress.js';
import { engineContext, liveSequenceTail, loadVersions, loadVoidState, lockCycles, persistPlan, type ProgramVersions, type Tx } from './store.js';
import type { VisitBody } from './loyalty.schemas.js';
import { notifyRewardsIssued } from '../../core/events/notification-signals.js';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

const ctxOf = (t: TenantContext, userId: string) => ({ tenantId: t.tenantId, userId, actorType: 'user' as const });
const VOID_EFFECT = { NC: 'no_points', A: 'reversed', B: 'recalculated', C: 'written_off_settled' } as const;

export function visitView(v: Selectable<VisitsTable>) {
  const n = (x: string | null) => (x === null ? null : Number(x));
  return {
    id: v.id,
    customerId: v.customer_id,
    branchId: v.branch_id,
    occurredAt: v.occurred_at,
    source: v.source,
    points: v.points,
    capped: v.points_capped,
    programVersionId: v.program_version_id,
    amountMinor: n(v.amount_minor),
    eligibleAmountMinor: n(v.eligible_amount_minor),
    suggestedEligibleAmountMinor: n(v.suggested_eligible_amount_minor),
    amountSource: v.amount_source,
    amountOverrideReason: v.amount_override_reason,
    currency: v.currency,
    reviewFlags: v.review_flags,
    reviewStatus: v.review_status,
    reviewedAt: v.reviewed_at,
    reviewNote: v.review_note,
    status: v.status,
    voidEffect: v.void_effect,
    voidedAt: v.voided_at,
    voidReason: v.void_reason,
    cooldownOverridden: v.cooldown_overridden,
    recordedByMembershipId: v.recorded_by_membership_id,
    performedByStaffMemberId: v.performed_by_staff_member_id,
    note: v.note,
  };
}

/** Branch scope (§6.4): restricted members act only in their locations. */
async function checkBranch(tx: Tx, t: TenantContext, branchId: string): Promise<Outcome<never> | null> {
  const b = await tx.selectFrom('branches').select(['id', 'status']).where('tenant_id', '=', t.tenantId).where('id', '=', branchId).executeTakeFirst();
  if (!b) return rejected(404, 'BRANCH_NOT_FOUND');
  if (b.status !== 'active' || (t.branchIds.length > 0 && !t.branchIds.includes(branchId))) return rejected(403, 'BRANCH_NOT_ALLOWED');
  return null;
}

interface Prepared {
  customerId: string;
  program: { id: string; status: 'draft' | 'active' | 'paused'; currentVersionId: string };
  versions: ProgramVersions;
  rules: VersionRules;
  current: VersionRules;
  result: PointsResult;
  suggested: number | null;
  amount: (AmountClassification & { eligibleAmountMinor: number }) | null;
  amountRequired: boolean;
  flags: ReviewFlag[];
  cooldownUntil: Date | null;
  cooldownOverridden: boolean;
  prices: Map<string, ServicePrice>;
  currency: string;
}

/**
 * Validation and computation shared by POST /visits and /visits/quote (§11.7). `record` takes the
 * customer mutex (L2) and the active cycle (L3); the quote reads without locks and never rejects for
 * a missing amount or an active cooldown — it reports them.
 */
async function prepare(tx: Tx, t: TenantContext, body: VisitBody, now: Date, mode: 'quote' | 'record'): Promise<Prepared | Outcome<never>> {
  const cq = tx.selectFrom('customers').select(['id', 'status']).where('tenant_id', '=', t.tenantId).where('id', '=', body.customerId);
  const customer = await (mode === 'record' ? cq.forNoKeyUpdate() : cq).executeTakeFirst();
  if (!customer) return rejected(404, 'CUSTOMER_NOT_FOUND');
  if (customer.status !== 'active') return rejected(409, 'CUSTOMER_INACTIVE', { customerStatus: customer.status });
  const branch = await checkBranch(tx, t, body.branchId);
  if (branch) return branch;

  const ids = body.lines.map((l) => l.serviceId);
  if (new Set(ids).size !== ids.length) return rejected(422, 'SERVICE_INVALID', { reason: 'duplicate' });
  const services = await tx.selectFrom('services').select(['id', 'price_type', 'price_minor']).where('tenant_id', '=', t.tenantId).where('status', '=', 'active').where('id', 'in', ids).execute();
  if (services.length !== ids.length) return rejected(422, 'SERVICE_INVALID');
  const prices = new Map<string, ServicePrice>(services.map((s) => [s.id, { id: s.id, priceType: s.price_type, priceMinor: s.price_minor === null ? null : Number(s.price_minor) }]));

  const tenant = await tx.selectFrom('tenants').select(['currency', 'settings']).where('id', '=', t.tenantId).executeTakeFirstOrThrow();
  const settings = readSettings(tenant.settings);
  if (body.performedByStaffMemberId) {
    const s = await tx.selectFrom('staff_members').select('id').where('tenant_id', '=', t.tenantId).where('id', '=', body.performedByStaffMemberId).where('status', '=', 'active').executeTakeFirst();
    if (!s) return rejected(422, 'STAFF_MEMBER_INVALID');
  } else if (settings.visitForm.requirePerformer && mode === 'record') {
    return rejected(422, 'STAFF_MEMBER_INVALID', { reason: 'required' });
  }

  const program = await ensureProgram(tx, t.tenantId);
  if (!program.current_version_id || program.status === 'draft') return rejected(409, 'PROGRAM_NOT_ACTIVE');
  const versions = await loadVersions(tx, t.tenantId, program.id);
  const [active] = await lockCycles(tx, t.tenantId, body.customerId, program.id, 'active', mode === 'record');
  const rules = versions.rules.get(active?.versionId ?? program.current_version_id)!;
  const current = versions.rules.get(program.current_version_id)!;

  let suggested: number | null = null;
  let amount: Prepared['amount'] = null;
  let amountRequired = false;
  let eligibleForPoints: number | null = null;
  if (rules.earningModel === 'per_amount') {
    suggested = suggestEligibleAmount(body.lines, prices, rules);
    if (body.eligibleAmountMinor === undefined) {
      if (mode === 'record') return rejected(422, 'AMOUNT_REQUIRED');
      amountRequired = true;
      eligibleForPoints = suggested;
    } else {
      const c = classifyAmountEntry(suggested, body.eligibleAmountMinor, body.amountMinor ?? null);
      if ('error' in c) return rejected(422, 'AMOUNT_EXCEEDS_TOTAL');
      if (c.source === 'override' && !body.amountOverrideReason && mode === 'record') return rejected(422, 'AMOUNT_OVERRIDE_REASON_REQUIRED');
      if (c.increased && !t.permissions.has('visits:amount_override')) return rejected(403, 'FORBIDDEN', { permission: 'visits:amount_override' });
      amount = { ...c, eligibleAmountMinor: body.eligibleAmountMinor };
      eligibleForPoints = body.eligibleAmountMinor;
    }
  } else {
    if (body.eligibleAmountMinor !== undefined) {
      return rejected(400, 'VALIDATION_FAILED', { errors: [{ path: 'eligibleAmountMinor', code: 'not_per_amount', message: 'only for per_amount programs' }] });
    }
    if (body.amountMinor !== undefined && !settings.visitForm.allowAmountEntry) {
      return rejected(400, 'VALIDATION_FAILED', { errors: [{ path: 'amountMinor', code: 'amount_entry_disabled', message: 'amount entry is disabled' }] });
    }
  }

  const r = pointsForVisit(program.status === 'active', rules, { lines: body.lines, eligibleAmountMinor: eligibleForPoints ?? (rules.earningModel === 'per_amount' ? 0 : null) });
  if ('error' in r) return rejected(422, 'AMOUNT_REQUIRED');

  let until: Date | null = null;
  let cooldownOverridden = false;
  if (body.cooldownOverride && t.role === 'staff') return rejected(403, 'FORBIDDEN', { reason: 'cooldown_override' });
  if (r.points > 0) {
    const last = await tx
      .selectFrom('visits')
      .select(sql<Date | null>`max(occurred_at)`.as('at'))
      .where('tenant_id', '=', t.tenantId)
      .where('customer_id', '=', body.customerId)
      .where('status', '=', 'confirmed')
      .where('points', '>', 0)
      .executeTakeFirst();
    until = cooldownUntil(last?.at ?? null, current);
    if (until && until > now) {
      if (!body.cooldownOverride) {
        if (mode === 'record') return rejected(409, 'LOYALTY_COOLDOWN_ACTIVE', { until: until.toISOString() });
      } else {
        cooldownOverridden = true;
      }
    } else {
      until = null;
    }
  }
  return {
    customerId: body.customerId,
    program: { id: program.id, status: program.status, currentVersionId: program.current_version_id },
    versions,
    rules,
    current,
    result: r,
    suggested,
    amount,
    amountRequired,
    flags: reviewFlags(rules, amount, r.capped, cooldownOverridden),
    cooldownUntil: until,
    cooldownOverridden,
    prices,
    currency: tenant.currency,
  };
}

/** POST /t/{slug}/visits/quote: a dry run for the confirmation sheet, no writes, no locks. */
export function quoteVisit(db: Kysely<Database>, t: TenantContext, userId: string, body: VisitBody) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    const p = await prepare(tx, t, body, now, 'quote');
    if (isOutcome(p)) return p;
    const [active] = await lockCycles(tx, t.tenantId, body.customerId, p.program.id, 'active', false);
    const plan = planEarn(engineContext(p.versions), { cycles: active ? [active] : [], entries: [], rewards: [] }, p.result.points, now, { visitId: 'quote' }, { id: p.current.id, requiredPoints: p.current.requiredPoints });
    return ok({
      points: p.result.points,
      capped: p.result.capped,
      completesRewards: plan.rewardsInserted.length,
      cooldownUntil: p.cooldownUntil,
      suggestedEligibleAmountMinor: p.suggested,
      amountRequired: p.amountRequired,
      amountClassification: p.amount ? { source: p.amount.source, increased: p.amount.increased, reasonRequired: p.amount.source === 'override' } : null,
      reviewFlags: p.flags,
      earningModel: p.rules.earningModel,
      programStatus: p.program.status,
    });
  });
}

/** POST /t/{slug}/visits (IK): T1 (§11.7). */
export async function recordVisit(db: Kysely<Database>, t: TenantContext, userId: string, key: string, body: VisitBody, locale: AppLocale, meta: RequestMeta) {
  return withTenantTx(db, ctxOf(t, userId), (tx, now) =>
    idempotent(tx, { tenantId: t.tenantId, key, membershipId: t.membershipId, endpoint: 'POST /t/{slug}/visits', request: body }, async (): Promise<Outcome<unknown>> => {
      const locked = await lockTenant(tx, t.tenantId, 'operate');
      if (isOutcome(locked)) return locked;
      const p = await prepare(tx, t, body, now, 'record');
      if (isOutcome(p)) return p;
      const visitId = uuidv7();
      const override = p.amount?.source === 'override';
      const row = await tx
        .insertInto('visits')
        .values({
          id: visitId,
          tenant_id: t.tenantId,
          customer_id: body.customerId,
          branch_id: body.branchId,
          recorded_by_membership_id: t.membershipId,
          performed_by_staff_member_id: body.performedByStaffMemberId ?? null,
          program_id: p.program.id,
          program_version_id: p.rules.id,
          points: p.result.points,
          points_capped: p.result.capped,
          amount_minor: body.amountMinor ?? null,
          eligible_amount_minor: p.amount?.eligibleAmountMinor ?? null,
          suggested_eligible_amount_minor: p.amount ? p.suggested : null,
          amount_source: p.amount?.source ?? null,
          amount_override_reason: override ? body.amountOverrideReason! : null,
          review_flags: p.flags,
          review_status: p.flags.length ? 'pending' : 'not_required',
          currency: body.amountMinor !== undefined || p.amount ? p.currency : null,
          source: body.source,
          occurred_at: now,
          cooldown_overridden: p.cooldownOverridden,
          cooldown_override_reason: p.cooldownOverridden ? body.cooldownOverride!.reason : null,
          note: body.note ?? null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await tx
        .insertInto('visit_services')
        .values(
          body.lines.map((l) => {
            const price = p.prices.get(l.serviceId)!;
            const line = p.result.lines.find((x) => x.serviceId === l.serviceId)!;
            return {
              tenant_id: t.tenantId,
              visit_id: visitId,
              service_id: l.serviceId,
              quantity: l.quantity,
              unit_price_minor: price.priceType === 'fixed' || price.priceType === 'from' ? price.priceMinor : null,
              eligible: line.eligible,
              points: line.points,
            };
          }),
        )
        .execute();
      let plan: Plan | null = null;
      if (p.result.points > 0) {
        const active = await lockCycles(tx, t.tenantId, body.customerId, p.program.id, 'active');
        const cycles = active.length ? active : await liveSequenceTail(tx, t.tenantId, body.customerId, p.program.id);
        plan = planEarn(engineContext(p.versions), { cycles, entries: [], rewards: [] }, p.result.points, now, { visitId }, { id: p.current.id, requiredPoints: p.current.requiredPoints });
        await persistPlan(tx, { tenantId: t.tenantId, customerId: body.customerId, programId: p.program.id, now, actorMembershipId: t.membershipId, currency: p.currency }, plan);
      }
      await tx.updateTable('customers').set({ last_visit_at: now }).where('tenant_id', '=', t.tenantId).where('id', '=', body.customerId).execute();

      const audit = { tenantId: t.tenantId, actorType: 'user' as const, actorUserId: userId, actorMembershipId: t.membershipId, ...meta };
      await recordAudit(tx, {
        ...audit,
        action: 'visit.created',
        targetType: 'visit',
        targetId: visitId,
        metadata: {
          customerId: body.customerId,
          points: p.result.points,
          capped: p.result.capped,
          versionId: p.rules.id,
          suggestedEligibleAmountMinor: p.suggested,
          eligibleAmountMinor: p.amount?.eligibleAmountMinor ?? null,
          amountMinor: body.amountMinor ?? null,
          amountSource: p.amount?.source ?? null,
          overrideReason: override ? body.amountOverrideReason : null,
          reviewFlags: p.flags,
        },
      });
      if (override) {
        await recordAudit(tx, { ...audit, action: 'visit.amount_overridden', targetType: 'visit', targetId: visitId, reason: body.amountOverrideReason!, metadata: { suggested: p.suggested, entered: p.amount!.eligibleAmountMinor, increased: p.amount!.increased } });
      }
      if (p.cooldownOverridden) {
        await recordAudit(tx, { ...audit, action: 'visit.cooldown_overridden', targetType: 'visit', targetId: visitId, reason: body.cooldownOverride!.reason });
      }
      for (const r of plan?.rewardsInserted ?? []) {
        await recordAudit(tx, { ...audit, action: 'reward.issued', targetType: 'reward', targetId: r.id, metadata: { visitId, cycleId: r.cycleId, type: r.definition.type } });
      }
      await notifyRewardsIssued(tx, t.tenantId, (plan?.rewardsInserted ?? []).map((r) => r.id));
      const loyalty = (await loyaltyFor(tx, t.tenantId, [body.customerId], locale)).get(body.customerId)!;
      return ok(
        {
          visit: visitView(row),
          pointsEarned: p.result.points,
          capped: p.result.capped,
          amountSource: p.amount?.source ?? null,
          reviewStatus: row.review_status,
          progress: loyalty.progress,
          rewardsIssued: loyalty.availableRewards.filter((r) => plan?.rewardsInserted.some((x) => x.id === r.id)),
          availableRewards: loyalty.availableRewards,
        },
        201,
      );
    }),
  );
}

export interface VisitFilters {
  from?: Date | undefined;
  to?: Date | undefined;
  branchId?: string | undefined;
  memberId?: string | undefined;
  staffMemberId?: string | undefined;
  customerId?: string | undefined;
  status?: 'confirmed' | 'voided' | undefined;
  voidEffect?: string | undefined;
  reviewStatus?: string | undefined;
  reviewFlag?: string | undefined;
  limit: number;
  cursor?: string | undefined;
}

const branchDenied = (t: TenantContext, branchId: string) =>
  t.branchIds.length > 0 && !t.branchIds.includes(branchId) ? rejected(403, 'BRANCH_NOT_ALLOWED', { branchId }) : null;

/** GET /t/{slug}/visits (visits:read): newest first, cursor on (occurred_at, id). */
export function listVisits(db: Kysely<Database>, t: TenantContext, userId: string, f: VisitFilters) {
  return withTenantTx(db, ctxOf(t, userId), async (tx) => {
    if (f.branchId) {
      const denied = branchDenied(t, f.branchId);
      if (denied) return denied;
    }
    let q = tx.selectFrom('visits').selectAll().where('tenant_id', '=', t.tenantId);
    if (t.branchIds.length > 0) q = q.where('branch_id', 'in', t.branchIds);
    if (f.from) q = q.where('occurred_at', '>=', f.from);
    if (f.to) q = q.where('occurred_at', '<', f.to);
    if (f.branchId) q = q.where('branch_id', '=', f.branchId);
    if (f.memberId) q = q.where('recorded_by_membership_id', '=', f.memberId);
    if (f.staffMemberId) q = q.where('performed_by_staff_member_id', '=', f.staffMemberId);
    if (f.customerId) q = q.where('customer_id', '=', f.customerId);
    if (f.status) q = q.where('status', '=', f.status);
    if (f.voidEffect) q = q.where('void_effect', '=', f.voidEffect as never);
    if (f.reviewStatus) q = q.where('review_status', '=', f.reviewStatus as never);
    if (f.reviewFlag) q = q.where(sql<boolean>`${f.reviewFlag} = any(review_flags)`);
    if (f.cursor) {
      const [at, id] = Buffer.from(f.cursor, 'base64url').toString().split('|');
      if (at && id) q = q.where(sql<boolean>`(occurred_at, id) < (${new Date(at)}, ${id}::uuid)`);
    }
    const rows = await q.orderBy('occurred_at', 'desc').orderBy('id', 'desc').limit(f.limit + 1).execute();
    const page = rows.slice(0, f.limit);
    const last = page.at(-1);
    const names = await visitNames(tx, t.tenantId, page);
    return ok({
      items: page.map((v) => ({ ...visitView(v), ...names(v) })),
      nextCursor: rows.length > f.limit && last ? Buffer.from(`${last.occurred_at.toISOString()}|${last.id}`).toString('base64url') : null,
    });
  });
}

/** Display names for visit rows (B-09 columns): customer, services, location, performer, recorder. */
export async function visitNames(tx: Tx, tenantId: string, visits: Selectable<VisitsTable>[]) {
  if (!visits.length) return () => ({ customer: null, services: [], branchName: null, performerName: null, recordedByName: null });
  const ids = visits.map((v) => v.id);
  const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => x !== null))];
  const [customers, lines, branches, staff, members] = await Promise.all([
    tx.selectFrom('customers').select(['id', 'first_name', 'last_name', 'status', 'member_code']).where('tenant_id', '=', tenantId).where('id', 'in', uniq(visits.map((v) => v.customer_id))).execute(),
    tx
      .selectFrom('visit_services as l')
      .innerJoin('services as s', (j) => j.onRef('s.tenant_id', '=', 'l.tenant_id').onRef('s.id', '=', 'l.service_id'))
      .select(['l.visit_id', 'l.service_id', 's.name', 'l.quantity', 'l.eligible'])
      .where('l.tenant_id', '=', tenantId)
      .where('l.visit_id', 'in', ids)
      .execute(),
    tx.selectFrom('branches').select(['id', 'name']).where('tenant_id', '=', tenantId).where('id', 'in', uniq(visits.map((v) => v.branch_id))).execute(),
    uniq(visits.map((v) => v.performed_by_staff_member_id)).length
      ? tx.selectFrom('staff_members').select(['id', 'display_name']).where('tenant_id', '=', tenantId).where('id', 'in', uniq(visits.map((v) => v.performed_by_staff_member_id))).execute()
      : Promise.resolve([]),
    tx.selectFrom('v_member_profiles').select(['membership_id', 'display_name']).where('tenant_id', '=', tenantId).where('membership_id', 'in', uniq(visits.map((v) => v.recorded_by_membership_id))).execute(),
  ]);
  return (v: Selectable<VisitsTable>) => {
    const c = customers.find((x) => x.id === v.customer_id);
    return {
      customer: c ? { id: c.id, name: c.status === 'anonymized' ? null : [c.first_name, c.last_name].filter(Boolean).join(' '), memberCode: c.member_code } : null,
      services: lines.filter((l) => l.visit_id === v.id).map((l) => ({ serviceId: l.service_id, name: l.name, quantity: l.quantity, eligible: l.eligible })),
      branchName: branches.find((b) => b.id === v.branch_id)?.name ?? null,
      performerName: staff.find((x) => x.id === v.performed_by_staff_member_id)?.display_name ?? null,
      recordedByName: members.find((m) => m.membership_id === v.recorded_by_membership_id)?.display_name ?? null,
    };
  };
}

/** GET /t/{slug}/visits/{id}: the visit, its lines and its ledger entries. */
export function getVisit(db: Kysely<Database>, t: TenantContext, userId: string, id: string) {
  return withTenantTx(db, ctxOf(t, userId), async (tx) => {
    const v = await tx.selectFrom('visits').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
    if (!v) return rejected(404, 'VISIT_NOT_FOUND');
    const denied = branchDenied(t, v.branch_id);
    if (denied) return denied;
    const [lines, entries] = await Promise.all([
      tx.selectFrom('visit_services').select(['service_id', 'quantity', 'unit_price_minor', 'eligible', 'points']).where('tenant_id', '=', t.tenantId).where('visit_id', '=', id).execute(),
      tx
        .selectFrom('loyalty_ledger_entries')
        .select(['id', 'cycle_id', 'entry_type', 'points', 'effective_at', 'recalculation_id', 'adjustment_kind', 'refund_amount_minor'])
        .where('tenant_id', '=', t.tenantId)
        .where((eb) => eb.or([eb('visit_id', '=', id), eb('related_visit_id', '=', id)]))
        .orderBy('created_at')
        .orderBy('id')
        .execute(),
    ]);
    const names = (await visitNames(tx, t.tenantId, [v]))(v);
    return ok({
      visit: { ...visitView(v), ...names },
      lines: lines.map((l) => ({ serviceId: l.service_id, quantity: l.quantity, unitPriceMinor: l.unit_price_minor === null ? null : Number(l.unit_price_minor), eligible: l.eligible, points: l.points })),
      ledgerEntries: entries.map((e) => ({ id: e.id, cycleId: e.cycle_id, type: e.entry_type, points: e.points, effectiveAt: e.effective_at, recalculationId: e.recalculation_id, adjustmentKind: e.adjustment_kind, refundAmountMinor: e.refund_amount_minor === null ? null : Number(e.refund_amount_minor) })),
    });
  });
}

/** Staff may void only their own visit inside the void window (§6.4, settings.staffVoidWindowMinutes). */
async function staffMayVoid(tx: Tx, t: TenantContext, v: Selectable<VisitsTable>, now: Date): Promise<boolean> {
  if (t.branchIds.length > 0 && !t.branchIds.includes(v.branch_id)) return false;
  if (t.role !== 'staff') return true;
  if (v.recorded_by_membership_id !== t.membershipId) return false;
  const tenant = await tx.selectFrom('tenants').select('settings').where('id', '=', t.tenantId).executeTakeFirstOrThrow();
  return now.getTime() - v.occurred_at.getTime() <= readSettings(tenant.settings).staffVoidWindowMinutes * 60_000;
}

/** Computes the void plan (shared by the preview and the void). */
async function planVoid(tx: Tx, t: TenantContext, v: Selectable<VisitsTable>, now: Date, lock: boolean) {
  const program = await ensureProgram(tx, t.tenantId);
  const versions = await loadVersions(tx, t.tenantId, program.id);
  const cycles = await lockCycles(tx, t.tenantId, v.customer_id, program.id, 'live', lock);
  if (lock) await tx.selectFrom('visits').select('id').where('tenant_id', '=', t.tenantId).where('id', '=', v.id).forNoKeyUpdate().execute(); // L4
  const state = await loadVoidState(tx, t.tenantId, v.id, cycles, lock);
  const k = classifyVoid(state, { id: v.id, points: v.points });
  const ctx = engineContext(versions);
  const current = program.current_version_id ? versions.rules.get(program.current_version_id)! : null;
  let plan: Plan | null = null;
  let dropped: string[] = [];
  if (k.case === 'A') plan = planReversal(ctx, state, v, now);
  if (k.case === 'B') {
    const fallback = current ? { id: current.id, requiredPoints: current.requiredPoints } : { id: cycles.at(-1)!.versionId, requiredPoints: cycles.at(-1)!.requiredPoints };
    const r = planRecalculation(ctx, state, v, k.tailFrom!, now, fallback);
    plan = r.plan;
    dropped = r.dropped.map((f) => f.sourceAdjustmentId ?? f.key);
  }
  const after = (() => {
    const changed = new Map([...(plan?.cyclesUpdated ?? []), ...(plan?.cyclesInserted ?? [])].map((c) => [c.id, c]));
    const all = [...cycles.map((c) => changed.get(c.id) ?? c), ...(plan?.cyclesInserted ?? [])];
    const active = all.find((c) => c.status === 'active');
    return active ? { earnedPoints: active.earnedPoints, requiredPoints: active.requiredPoints } : null;
  })();
  return { program, k, plan, dropped, after, state };
}

/** GET /t/{slug}/visits/{id}/void-preview: case, effect and consequences, without writing (§11.9). */
export function voidPreview(db: Kysely<Database>, t: TenantContext, userId: string, id: string) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    const v = await tx.selectFrom('visits').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
    if (!v) return rejected(404, 'VISIT_NOT_FOUND');
    const denied = branchDenied(t, v.branch_id);
    if (denied) return denied;
    if (v.status === 'voided') return rejected(409, 'VISIT_ALREADY_VOIDED');
    const r = await planVoid(tx, t, v, now, false);
    return ok({
      case: r.k.case,
      effect: VOID_EFFECT[r.k.case],
      progressAfter: r.after,
      rewardsAffected: { cancelled: r.plan?.rewardsCancelled ?? [], issued: r.plan?.rewardsInserted.length ?? 0, settled: r.k.settledRewardIds },
      droppedAdjustments: r.dropped,
      requiresAcknowledgement: r.k.case === 'C',
      allowed: (await staffMayVoid(tx, t, v, now)) && (r.k.case !== 'C' || t.permissions.has('visits:void_settled')),
    });
  });
}

/** POST /t/{slug}/visits/{id}/void (IK): T3 (§11.9). L0 → L1 → (lookup) → L2 → L3 → L4 → L5. */
export async function voidVisit(db: Kysely<Database>, t: TenantContext, userId: string, id: string, key: string, body: { reason: string; acknowledgeSettled: boolean }, locale: AppLocale, meta: RequestMeta) {
  return withTenantTx(db, ctxOf(t, userId), (tx, now) =>
    idempotent(tx, { tenantId: t.tenantId, key, membershipId: t.membershipId, endpoint: 'POST /t/{slug}/visits/{id}/void', request: { id, ...body } }, async (): Promise<Outcome<unknown>> => {
      const locked = await lockTenant(tx, t.tenantId, 'operate');
      if (isOutcome(locked)) return locked;
      const v0 = await tx.selectFrom('visits').select('customer_id').where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
      if (!v0) return rejected(404, 'VISIT_NOT_FOUND');
      await tx.selectFrom('customers').select('id').where('tenant_id', '=', t.tenantId).where('id', '=', v0.customer_id).forNoKeyUpdate().execute(); // L2
      const v = await tx.selectFrom('visits').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirstOrThrow();
      const denied = branchDenied(t, v.branch_id);
      if (denied) return denied;
      if (v.status === 'voided') return rejected(409, 'VISIT_ALREADY_VOIDED');
      if (!(await staffMayVoid(tx, t, v, now))) return rejected(403, 'FORBIDDEN', { reason: 'void_window' });
      const r = await planVoid(tx, t, v, now, true);
      if (r.k.case === 'C') {
        if (!t.permissions.has('visits:void_settled')) return rejected(403, 'FORBIDDEN', { permission: 'visits:void_settled' });
        if (!body.acknowledgeSettled) return rejected(409, 'VOID_AFFECTS_SETTLED_CYCLE', { settledRewardIds: r.k.settledRewardIds });
      }
      const updated = await tx
        .updateTable('visits')
        .set({
          status: 'voided',
          voided_at: now,
          voided_by_membership_id: t.membershipId,
          void_reason: body.reason,
          void_effect: VOID_EFFECT[r.k.case],
          ...(v.review_status === 'pending' ? { review_status: 'voided' as const } : {}),
        })
        .where('tenant_id', '=', t.tenantId)
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirstOrThrow();
      const tenant = await tx.selectFrom('tenants').select('currency').where('id', '=', t.tenantId).executeTakeFirstOrThrow();
      if (r.plan) {
        await persistPlan(tx, { tenantId: t.tenantId, customerId: v.customer_id, programId: r.program.id, now, actorMembershipId: t.membershipId, currency: tenant.currency, triggerVisitId: id }, r.plan);
      }
      const audit = { tenantId: t.tenantId, actorType: 'user' as const, actorUserId: userId, actorMembershipId: t.membershipId, ...meta };
      await recordAudit(tx, {
        ...audit,
        action: 'visit.voided',
        targetType: 'visit',
        targetId: id,
        reason: body.reason,
        metadata: { case: r.k.case, points: v.points, recalculationId: r.plan?.recalculation?.id ?? null, settledRewardIds: r.k.settledRewardIds, droppedAdjustments: r.dropped },
      });
      for (const rid of r.plan?.rewardsCancelled ?? []) await recordAudit(tx, { ...audit, action: 'reward.cancelled', targetType: 'reward', targetId: rid, metadata: { kind: 'recalculation', visitId: id } });
      for (const rw of r.plan?.rewardsInserted ?? []) await recordAudit(tx, { ...audit, action: 'reward.issued', targetType: 'reward', targetId: rw.id, metadata: { recalculationId: r.plan!.recalculation!.id, status: rw.status } });
      const loyalty = (await loyaltyFor(tx, t.tenantId, [v.customer_id], locale)).get(v.customer_id)!;
      return ok({
        visit: visitView(updated),
        effect: VOID_EFFECT[r.k.case],
        progress: loyalty.progress,
        recalculation: r.plan?.recalculation ? { ...r.plan.recalculation, droppedAdjustments: r.dropped } : null,
      });
    }),
  );
}

/** POST /t/{slug}/visits/{id}/review (IK, visits:review): pending → accepted (DEC-36). */
export async function reviewVisit(db: Kysely<Database>, t: TenantContext, userId: string, id: string, key: string, note: string | undefined, meta: RequestMeta) {
  return withTenantTx(db, ctxOf(t, userId), (tx, now) =>
    idempotent(tx, { tenantId: t.tenantId, key, membershipId: t.membershipId, endpoint: 'POST /t/{slug}/visits/{id}/review', request: { id, note } }, async (): Promise<Outcome<unknown>> => {
      const locked = await lockTenant(tx, t.tenantId, 'operate');
      if (isOutcome(locked)) return locked;
      const v0 = await tx.selectFrom('visits').select('customer_id').where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
      if (!v0) return rejected(404, 'VISIT_NOT_FOUND');
      await tx.selectFrom('customers').select('id').where('tenant_id', '=', t.tenantId).where('id', '=', v0.customer_id).forNoKeyUpdate().execute();
      const v = await tx.selectFrom('visits').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).forNoKeyUpdate().executeTakeFirstOrThrow();
      const denied = branchDenied(t, v.branch_id);
      if (denied) return denied;
      if (v.review_status !== 'pending') return rejected(409, 'VISIT_NOT_PENDING_REVIEW', { reviewStatus: v.review_status });
      const updated = await tx
        .updateTable('visits')
        .set({ review_status: 'accepted', reviewed_by_membership_id: t.membershipId, reviewed_at: now, review_note: note ?? null })
        .where('tenant_id', '=', t.tenantId)
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'visit.reviewed', targetType: 'visit', targetId: id, metadata: { flags: v.review_flags, note: note ?? null }, ...meta });
      return ok({ visit: visitView(updated) });
    }),
  );
}

/**
 * POST /t/{slug}/visits/{id}/partial-refund (IK, loyalty:adjust): points removed with the visit's own
 * rules, posted as a `partial_refund` adjustment into the active cycle (§11.16 #5, I13).
 */
export async function partialRefund(db: Kysely<Database>, t: TenantContext, userId: string, id: string, key: string, body: { refundAmountMinor: number; reason: string }, locale: AppLocale, meta: RequestMeta) {
  return withTenantTx(db, ctxOf(t, userId), (tx, now) =>
    idempotent(tx, { tenantId: t.tenantId, key, membershipId: t.membershipId, endpoint: 'POST /t/{slug}/visits/{id}/partial-refund', request: { id, ...body } }, async (): Promise<Outcome<unknown>> => {
      const locked = await lockTenant(tx, t.tenantId, 'operate');
      if (isOutcome(locked)) return locked;
      const v0 = await tx.selectFrom('visits').select('customer_id').where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirst();
      if (!v0) return rejected(404, 'VISIT_NOT_FOUND');
      await tx.selectFrom('customers').select('id').where('tenant_id', '=', t.tenantId).where('id', '=', v0.customer_id).forNoKeyUpdate().execute(); // L2
      const program = await ensureProgram(tx, t.tenantId);
      const cycles = await lockCycles(tx, t.tenantId, v0.customer_id, program.id, 'active'); // L3
      const v = await tx.selectFrom('visits').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).executeTakeFirstOrThrow();
      const denied = branchDenied(t, v.branch_id);
      if (denied) return denied;
      if (v.status === 'voided') return rejected(409, 'VISIT_ALREADY_VOIDED');
      const versions = await loadVersions(tx, t.tenantId, program.id);
      const rules = v.program_version_id ? versions.rules.get(v.program_version_id) : undefined;
      if (!rules || rules.earningModel !== 'per_amount' || v.eligible_amount_minor === null) return rejected(422, 'REFUND_NOT_APPLICABLE', { reason: 'not_per_amount' });
      const prior = await tx
        .selectFrom('loyalty_ledger_entries')
        .select(['points', 'refund_amount_minor'])
        .where('tenant_id', '=', t.tenantId)
        .where('related_visit_id', '=', id)
        .where('adjustment_kind', '=', 'partial_refund')
        .execute();
      const soFar = prior.reduce((s, e) => s + Number(e.refund_amount_minor), 0);
      const eligible = Number(v.eligible_amount_minor);
      if (soFar + body.refundAmountMinor > eligible) return rejected(422, 'REFUND_EXCEEDS_AMOUNT', { eligibleAmountMinor: eligible, refundedTotalMinor: soFar });
      const removed = prior.reduce((s, e) => s - e.points, 0);
      const points = partialRefundPoints(rules, eligible, soFar, body.refundAmountMinor, v.points, removed);
      if (points === 0) return rejected(422, 'REFUND_NOT_APPLICABLE', { reason: 'no_points_to_remove' });
      const plan = planDebit(engineContext(versions), { cycles, entries: [], rewards: [] }, points, now, {
        groupId: uuidv7(),
        kind: 'partial_refund',
        reason: body.reason,
        relatedVisitId: id,
        refundAmountMinor: body.refundAmountMinor,
      });
      if ('error' in plan) return rejected(409, 'ADJUSTMENT_EXCEEDS_PROGRESS', { available: plan.available, required: points });
      const tenant = await tx.selectFrom('tenants').select('currency').where('id', '=', t.tenantId).executeTakeFirstOrThrow();
      await persistPlan(tx, { tenantId: t.tenantId, customerId: v.customer_id, programId: program.id, now, actorMembershipId: t.membershipId, currency: tenant.currency }, plan);
      await recordAudit(tx, {
        tenantId: t.tenantId,
        actorType: 'user',
        actorUserId: userId,
        actorMembershipId: t.membershipId,
        action: 'loyalty.partial_refund',
        targetType: 'visit',
        targetId: id,
        reason: body.reason,
        metadata: { refundAmountMinor: body.refundAmountMinor, refundedTotalMinor: soFar + body.refundAmountMinor, pointsRemoved: points, entryId: plan.entries[0]!.id },
        ...meta,
      });
      const loyalty = (await loyaltyFor(tx, t.tenantId, [v.customer_id], locale)).get(v.customer_id)!;
      return ok({ entry: { id: plan.entries[0]!.id, points: -points }, pointsRemoved: points, refundedTotalMinor: soFar + body.refundAmountMinor, progress: loyalty.progress }, 201);
    }),
  );
}

export type { Plan };
