import { sql, type Selectable, type Transaction } from 'kysely';
import { EntitlementMap, FullEntitlementMap, ok, rejected, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import { uniqueViolation } from '../../core/db/pg-errors.js';
import type { Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { uuidv7 } from '../../core/ids.js';
import { settlePayment, type BillingDeps, type SettleResult } from './activation.js';
import { issuanceRejection, issueDocument, snapshotOf, voidInvoice } from './documents.js';
import { processPaymentEvent } from './jobs.js';
import { invoiceView, planByCode } from './subscription.service.js';
import { checkDowngrade, planEntitlements } from './usage.js';

/**
 * Platform billing (admin-api, lp_platform, plan §15.7, §19.11, A-05–A-08). Changes to tenant rows run
 * in that tenant's context with actor_type 'platform'; every change is audited with the platform user.
 */
type Tx = Transaction<Database>;
const pctx = (tenantId: string, userId: string) => ({ tenantId, userId, actorType: 'platform' as const });
const num = (v: string | number | null) => (v === null ? null : Number(v));

function cursorFilter<T extends { at: Date; id: string }>(c: string | undefined): T | null {
  if (!c) return null;
  const [at, id] = Buffer.from(c, 'base64url').toString().split('|');
  const d = new Date(at ?? '');
  return Number.isNaN(d.getTime()) || !id ? null : ({ at: d, id } as T);
}
const cursorOf = (at: Date, id: string) => Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');

// ───────────────────────────── subscriptions (A-05) ─────────────────────────────

export async function listSubscriptions(deps: Pick<BillingDeps, 'db'>, q: { q?: string | undefined; status?: string | undefined; limit: number; cursor?: string | undefined }) {
  let query = deps.db
    .selectFrom('subscriptions as s')
    .innerJoin('tenants as t', 't.id', 's.tenant_id')
    .innerJoin('plans as p', 'p.id', 's.plan_id')
    .select(['s.id', 's.status', 's.billing_interval', 's.price_minor', 's.currency', 's.trial_ends_at', 's.current_period_end', 's.cancel_at_period_end', 's.overrides_expire_at', 's.entitlement_overrides', 's.created_at', 't.id as tenant_id', 't.name as tenant_name', 't.slug', 't.status as tenant_status', 'p.code as plan_code', 'p.name as plan_name']);
  if (q.q) {
    const like = `%${q.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    query = query.where((eb) => eb.or([eb('t.name', 'ilike', like), eb('t.slug', 'ilike', like)]));
  }
  if (q.status) query = query.where('s.status', '=', q.status as never);
  const c = cursorFilter(q.cursor);
  if (c) query = query.where((eb) => eb.or([eb('s.created_at', '<', c.at), eb.and([eb('s.created_at', '=', c.at), eb('s.id', '<', c.id)])]));
  const rows = await query.orderBy('s.created_at', 'desc').orderBy('s.id', 'desc').limit(q.limit + 1).execute();
  const page = rows.slice(0, q.limit);
  const last = page[page.length - 1];
  return ok({
    items: page.map((r) => ({
      id: r.id,
      status: r.status,
      interval: r.billing_interval,
      priceMinor: Number(r.price_minor),
      currency: r.currency,
      trialEndsAt: r.trial_ends_at,
      currentPeriodEnd: r.current_period_end,
      cancelAtPeriodEnd: r.cancel_at_period_end,
      hasOverrides: Object.keys(r.entitlement_overrides).length > 0,
      overridesExpireAt: r.overrides_expire_at,
      tenant: { id: r.tenant_id, name: r.tenant_name, slug: r.slug, status: r.tenant_status },
      plan: { code: r.plan_code, name: r.plan_name },
    })),
    nextCursor: rows.length > q.limit && last ? cursorOf(last.created_at, last.id) : null,
  });
}

export async function getSubscription(deps: Pick<BillingDeps, 'db'>, id: string) {
  const s = await deps.db
    .selectFrom('subscriptions as s')
    .innerJoin('tenants as t', 't.id', 's.tenant_id')
    .innerJoin('plans as p', 'p.id', 's.plan_id')
    .selectAll('s')
    .select(['t.name as tenant_name', 't.slug', 't.status as tenant_status', 'p.code as plan_code', 'p.name as plan_name'])
    .where('s.id', '=', id)
    .executeTakeFirst();
  if (!s) return rejected(404, 'SUBSCRIPTION_NOT_FOUND');
  const ents = await deps.db.selectFrom('plan_entitlements').select(['key', 'value']).where('plan_id', '=', s.plan_id).execute();
  const pending = s.pending_plan_id ? await deps.db.selectFrom('plans').select(['code', 'name']).where('id', '=', s.pending_plan_id).executeTakeFirst() : null;
  return ok({
    id: s.id,
    status: s.status,
    interval: s.billing_interval,
    priceMinor: Number(s.price_minor),
    currency: s.currency,
    trialEndsAt: s.trial_ends_at,
    currentPeriodStart: s.current_period_start,
    currentPeriodEnd: s.current_period_end,
    cancelAtPeriodEnd: s.cancel_at_period_end,
    graceEndsAt: s.grace_ends_at,
    pendingChange: pending ? { planCode: pending.code, planName: pending.name, interval: s.pending_interval } : null,
    tenant: { id: s.tenant_id, name: s.tenant_name, slug: s.slug, status: s.tenant_status },
    plan: { code: s.plan_code, name: s.plan_name, entitlements: Object.fromEntries(ents.map((e) => [e.key, e.value])) },
    entitlementOverrides: s.entitlement_overrides,
    overridesExpireAt: s.overrides_expire_at,
  });
}

export interface PatchSubscriptionBody {
  trialEndsAt?: string | undefined;
  planCode?: string | undefined;
  entitlementOverrides?: Record<string, unknown> | undefined;
  overridesExpireAt?: string | null | undefined;
  reason: string;
}

/** PATCH /platform/subscriptions/{id} (A-05): trial end, plan, overrides with expiry — audited. */
export async function patchSubscription(deps: Pick<BillingDeps, 'db'>, userId: string, id: string, body: PatchSubscriptionBody): Promise<Outcome<unknown>> {
  const head = await deps.db.selectFrom('subscriptions').select(['tenant_id']).where('id', '=', id).executeTakeFirst();
  if (!head) return rejected(404, 'SUBSCRIPTION_NOT_FOUND');
  if (body.entitlementOverrides !== undefined) {
    const parsed = EntitlementMap.safeParse(body.entitlementOverrides);
    if (!parsed.success) return rejected(422, 'ENTITLEMENT_INVALID', { issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
  }
  const out = await withTenantTx(deps.db, pctx(head.tenant_id, userId), async (tx, now) => {
    await tx.selectFrom('tenants').select('id').where('id', '=', head.tenant_id).forUpdate().executeTakeFirstOrThrow();
    const sub = await tx.selectFrom('subscriptions').selectAll().where('id', '=', id).forUpdate().executeTakeFirstOrThrow();
    const changes: Record<string, unknown> = {};
    const values: Partial<Record<string, unknown>> = {};
    if (body.trialEndsAt !== undefined) {
      if (sub.status !== 'trialing') return rejected(409, 'INVALID_TRANSITION', { reason: 'not_trialing' });
      const at = new Date(body.trialEndsAt);
      if (at <= sub.current_period_start) return rejected(422, 'VALIDATION_FAILED', { field: 'trialEndsAt' });
      values.trial_ends_at = at;
      values.current_period_end = at;
      await tx.updateTable('tenants').set({ trial_ends_at: at }).where('id', '=', sub.tenant_id).execute();
      changes.trialEndsAt = { from: sub.trial_ends_at, to: at };
    }
    const overrides = body.entitlementOverrides ?? sub.entitlement_overrides;
    const expires = body.overridesExpireAt === undefined ? sub.overrides_expire_at : body.overridesExpireAt === null ? null : new Date(body.overridesExpireAt);
    if (body.entitlementOverrides !== undefined) {
      values.entitlement_overrides = JSON.stringify(overrides);
      changes.entitlementOverrides = { from: sub.entitlement_overrides, to: overrides };
    }
    if (body.overridesExpireAt !== undefined) {
      values.overrides_expire_at = expires;
      changes.overridesExpireAt = { from: sub.overrides_expire_at, to: expires };
    }
    if (body.planCode !== undefined) {
      const plan = await planByCode(tx, body.planCode);
      if (!plan) return rejected(404, 'PLAN_NOT_FOUND');
      const price = sub.billing_interval === 'month' ? plan.price_monthly_minor : plan.price_annual_minor;
      if (price === null) return rejected(404, 'PLAN_NOT_FOUND', { reason: 'no_price_for_interval' });
      const refused = await checkDowngrade(tx, sub.tenant_id, await planEntitlements(tx, plan.id, overrides, expires, now));
      if (refused) return refused;
      values.plan_id = plan.id;
      values.price_minor = price;
      changes.plan = { from: sub.plan_id, to: plan.id, code: plan.code };
    } else if (body.entitlementOverrides !== undefined || body.overridesExpireAt !== undefined) {
      // Overrides that drop below usage are allowed (existing data stays; new creations are blocked, §15.8).
    }
    if (!Object.keys(values).length) return rejected(422, 'VALIDATION_FAILED', { reason: 'no_changes' });
    await tx.updateTable('subscriptions').set(values as never).where('id', '=', id).execute();
    await recordAudit(tx, { tenantId: sub.tenant_id, actorType: 'platform', actorUserId: userId, action: 'subscription.updated_by_platform', targetType: 'subscription', targetId: id, reason: body.reason, metadata: changes });
    return ok({ id });
  });
  if (out.kind === 'rejected') return out;
  return getSubscription(deps, id);
}

// ───────────────────────────── plans (A-06) ─────────────────────────────

export async function listPlans(deps: Pick<BillingDeps, 'db'>) {
  const plans = await deps.db.selectFrom('plans').selectAll().orderBy('sort_order').orderBy('code').execute();
  const ents = await deps.db.selectFrom('plan_entitlements').select(['plan_id', 'key', 'value']).execute();
  const usage = await deps.db.selectFrom('subscriptions').select(['plan_id', sql<number>`count(*)::int`.as('n')]).where('status', 'in', ['trialing', 'active', 'past_due', 'suspended']).groupBy('plan_id').execute();
  const used = new Map(usage.map((u) => [u.plan_id, u.n]));
  return ok({
    items: plans.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      description: p.description,
      status: p.status,
      currency: p.currency,
      priceMonthlyMinor: num(p.price_monthly_minor),
      priceAnnualMinor: num(p.price_annual_minor),
      trialDays: p.trial_days,
      isPublic: p.is_public,
      sortOrder: p.sort_order,
      liveSubscriptions: used.get(p.id) ?? 0,
      entitlements: Object.fromEntries(ents.filter((e) => e.plan_id === p.id).map((e) => [e.key, e.value])),
    })),
  });
}

export interface PlanBody {
  code?: string | undefined;
  name?: string | undefined;
  description?: string | null | undefined;
  status?: 'active' | 'retired' | undefined;
  priceMonthlyMinor?: number | null | undefined;
  priceAnnualMinor?: number | null | undefined;
  trialDays?: number | undefined;
  isPublic?: boolean | undefined;
  sortOrder?: number | undefined;
  entitlements?: Record<string, unknown> | undefined;
  reason?: string | undefined;
}

async function platformAudit(tx: Tx, userId: string, action: string, targetType: string, targetId: string, metadata: Record<string, unknown>, reason?: string) {
  await recordAudit(tx, { tenantId: null, actorType: 'platform', actorUserId: userId, action, targetType, targetId, metadata, ...(reason ? { reason } : {}) });
}

/** POST /platform/plans: a full entitlement map is required (every registry key, §15.8). */
export async function createPlan(deps: Pick<BillingDeps, 'db'>, userId: string, body: PlanBody): Promise<Outcome<unknown>> {
  const ents = FullEntitlementMap.safeParse(body.entitlements);
  if (!ents.success) return rejected(422, 'ENTITLEMENT_INVALID', { issues: ents.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
  try {
    const id = await deps.db.transaction().execute(async (tx) => {
      const plan = await tx
        .insertInto('plans')
        .values({
          code: body.code!,
          name: body.name!,
          description: body.description ?? null,
          price_monthly_minor: body.priceMonthlyMinor ?? null,
          price_annual_minor: body.priceAnnualMinor ?? null,
          trial_days: body.trialDays ?? 14,
          is_public: body.isPublic ?? true,
          sort_order: body.sortOrder ?? 0,
        } as never)
        .returning('id')
        .executeTakeFirstOrThrow();
      await tx.insertInto('plan_entitlements').values(Object.entries(ents.data).map(([key, value]) => ({ plan_id: plan.id, key, value: JSON.stringify(value) }))).execute();
      await platformAudit(tx, userId, 'plan.created', 'plan', plan.id, { code: body.code, priceMonthlyMinor: body.priceMonthlyMinor ?? null, priceAnnualMinor: body.priceAnnualMinor ?? null });
      return plan.id;
    });
    return ok({ id }, 201);
  } catch (err) {
    if (uniqueViolation(err) !== undefined) return rejected(409, 'NAME_TAKEN', { field: 'code' });
    throw err;
  }
}

export const priceChanged = (body: PlanBody) => body.priceMonthlyMinor !== undefined || body.priceAnnualMinor !== undefined;

/** PATCH /platform/plans/{id}: price changes need a TOTP re-auth (route) and affect new invoices only [DEC-11]. */
export async function updatePlan(deps: Pick<BillingDeps, 'db'>, userId: string, id: string, body: PlanBody): Promise<Outcome<unknown>> {
  return deps.db.transaction().execute(async (tx) => {
    const plan = await tx.selectFrom('plans').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
    if (!plan) return rejected(404, 'PLAN_NOT_FOUND');
    const values: Record<string, unknown> = {};
    if (body.name !== undefined) values.name = body.name;
    if (body.description !== undefined) values.description = body.description;
    if (body.status !== undefined) values.status = body.status;
    if (body.priceMonthlyMinor !== undefined) values.price_monthly_minor = body.priceMonthlyMinor;
    if (body.priceAnnualMinor !== undefined) values.price_annual_minor = body.priceAnnualMinor;
    if (body.trialDays !== undefined) values.trial_days = body.trialDays;
    if (body.isPublic !== undefined) values.is_public = body.isPublic;
    if (body.sortOrder !== undefined) values.sort_order = body.sortOrder;
    if (!Object.keys(values).length) return rejected(422, 'VALIDATION_FAILED', { reason: 'no_changes' });
    const monthly = 'price_monthly_minor' in values ? values.price_monthly_minor : plan.price_monthly_minor;
    const annual = 'price_annual_minor' in values ? values.price_annual_minor : plan.price_annual_minor;
    if (monthly === null && annual === null) return rejected(422, 'VALIDATION_FAILED', { reason: 'a_price_is_required' });
    await tx.updateTable('plans').set(values as never).where('id', '=', id).execute();
    await platformAudit(tx, userId, 'plan.updated', 'plan', id, { from: { name: plan.name, status: plan.status, priceMonthlyMinor: num(plan.price_monthly_minor), priceAnnualMinor: num(plan.price_annual_minor), trialDays: plan.trial_days }, to: body }, body.reason);
    return ok({ id });
  });
}

/** PUT /platform/plans/{id}/entitlements: the complete map, validated against the registry. */
export async function putEntitlements(deps: Pick<BillingDeps, 'db'>, userId: string, id: string, body: { entitlements: unknown; reason?: string | undefined }): Promise<Outcome<unknown>> {
  const ents = FullEntitlementMap.safeParse(body.entitlements);
  if (!ents.success) return rejected(422, 'ENTITLEMENT_INVALID', { issues: ents.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
  return deps.db.transaction().execute(async (tx) => {
    const plan = await tx.selectFrom('plans').select('id').where('id', '=', id).forUpdate().executeTakeFirst();
    if (!plan) return rejected(404, 'PLAN_NOT_FOUND');
    const before = await tx.selectFrom('plan_entitlements').select(['key', 'value']).where('plan_id', '=', id).execute();
    for (const [key, value] of Object.entries(ents.data)) {
      await tx
        .insertInto('plan_entitlements')
        .values({ plan_id: id, key, value: JSON.stringify(value) })
        .onConflict((oc) => oc.columns(['plan_id', 'key']).doUpdateSet({ value: JSON.stringify(value) }))
        .execute();
    }
    await platformAudit(tx, userId, 'plan.entitlements_updated', 'plan', id, { from: Object.fromEntries(before.map((b) => [b.key, b.value])), to: ents.data }, body.reason);
    return ok({ id });
  });
}

// ───────────────────────────── invoices and credit notes (A-08) ─────────────────────────────

export async function listInvoices(deps: Pick<BillingDeps, 'db'>, q: { status?: string | undefined; documentType?: string | undefined; tenantId?: string | undefined; q?: string | undefined; limit: number; cursor?: string | undefined }) {
  let query = deps.db.selectFrom('invoices as i').innerJoin('tenants as t', 't.id', 'i.tenant_id').selectAll('i').select(['t.name as tenant_name', 't.slug']).where('i.status', '!=', 'draft');
  if (q.status) query = query.where('i.status', '=', q.status as never);
  if (q.documentType) query = query.where('i.document_type', '=', q.documentType as never);
  if (q.tenantId) query = query.where('i.tenant_id', '=', q.tenantId);
  if (q.q) query = query.where((eb) => eb.or([eb('i.number', 'ilike', `%${q.q}%`), eb('t.name', 'ilike', `%${q.q!.replace(/[\\%_]/g, (m) => `\\${m}`)}%`)]));
  const c = cursorFilter(q.cursor);
  if (c) query = query.where((eb) => eb.or([eb('i.issued_at', '<', c.at), eb.and([eb('i.issued_at', '=', c.at), eb('i.id', '<', c.id)])]));
  const rows = await query.orderBy('i.issued_at', 'desc').orderBy('i.id', 'desc').limit(q.limit + 1).execute();
  const page = rows.slice(0, q.limit);
  const last = page[page.length - 1];
  return ok({ items: page.map((r) => ({ ...invoiceView(r), tenant: { id: r.tenant_id, name: r.tenant_name, slug: r.slug } })), nextCursor: rows.length > q.limit && last?.issued_at ? cursorOf(last.issued_at, last.id) : null });
}

export async function getInvoice(deps: Pick<BillingDeps, 'db'>, id: string) {
  const inv = await deps.db.selectFrom('invoices as i').innerJoin('tenants as t', 't.id', 'i.tenant_id').selectAll('i').select(['t.name as tenant_name', 't.slug']).where('i.id', '=', id).where('i.status', '!=', 'draft').executeTakeFirst();
  if (!inv) return rejected(404, 'INVOICE_NOT_FOUND');
  const [lines, payments, credits, corrects] = await Promise.all([
    deps.db.selectFrom('invoice_lines').selectAll().where('invoice_id', '=', id).orderBy('line_no').execute(),
    deps.db.selectFrom('payments').selectAll().where('invoice_id', '=', id).orderBy('created_at').execute(),
    deps.db.selectFrom('invoices').select(['id', 'number', 'total_minor', 'issued_at']).where('corrects_invoice_id', '=', id).orderBy('issued_at').execute(),
    inv.corrects_invoice_id ? deps.db.selectFrom('invoices').select('number').where('id', '=', inv.corrects_invoice_id).executeTakeFirst() : Promise.resolve(undefined),
  ]);
  return ok({
    ...invoiceView(inv, corrects?.number ?? null),
    tenant: { id: inv.tenant_id, name: inv.tenant_name, slug: inv.slug },
    snapshot: inv.billing_snapshot,
    lines: lines.map((l) => ({ lineNo: l.line_no, kind: l.kind, description: l.description, quantity: l.quantity, unitPriceMinor: Number(l.unit_price_minor), taxRateBp: l.tax_rate_bp, taxMinor: Number(l.tax_minor), lineTotalMinor: Number(l.line_total_minor) })),
    payments: payments.map(paymentView),
    creditNotes: credits.map((c) => ({ id: c.id, number: c.number, totalMinor: Number(c.total_minor), issuedAt: c.issued_at })),
  });
}

/** POST /platform/invoices/{id}/void: unpaid invoices only; the number is kept (§15.3). */
export async function voidInvoiceByPlatform(deps: Pick<BillingDeps, 'db'>, userId: string, id: string, reason: string): Promise<Outcome<unknown>> {
  const head = await deps.db.selectFrom('invoices').select(['tenant_id', 'document_type']).where('id', '=', id).executeTakeFirst();
  if (!head || head.document_type !== 'invoice') return rejected(404, 'INVOICE_NOT_FOUND');
  return withTenantTx(deps.db, pctx(head.tenant_id, userId), async (tx, now) => {
    const inv = await tx.selectFrom('invoices').select(['id', 'number', 'status', 'amount_paid_minor']).where('id', '=', id).forUpdate().executeTakeFirstOrThrow();
    if (!(await voidInvoice(tx, head.tenant_id, id, reason, now))) return rejected(409, 'INVOICE_NOT_OPEN', { status: inv.status, amountPaidMinor: Number(inv.amount_paid_minor) });
    await recordAudit(tx, { tenantId: head.tenant_id, actorType: 'platform', actorUserId: userId, action: 'billing.invoice_voided', targetType: 'invoice', targetId: id, reason, metadata: { number: inv.number } });
    return ok({ id, status: 'void' });
  });
}

/**
 * Credit note on a paid invoice (§15.7). Returns the credit note id. A credit of the whole invoice
 * also credits the stamp duty; a partial credit covers at most total − stamp duty − already credited.
 */
async function issueCreditNote(tx: Tx, deps: Pick<BillingDeps, 'allowUnconfirmedTax' | 'jobs'>, invoiceId: string, tenantId: string, amountMinor: number, reason: string, now: Date): Promise<Outcome<{ id: string; number: string }>> {
  const inv = await tx.selectFrom('invoices').selectAll().where('tenant_id', '=', tenantId).where('id', '=', invoiceId).forUpdate().executeTakeFirstOrThrow();
  if (inv.document_type !== 'invoice' || inv.status !== 'paid') return rejected(409, 'INVOICE_NOT_OPEN', { status: inv.status, reason: 'credit_notes_need_a_paid_invoice' });
  const total = Number(inv.total_minor);
  const credited = Number(inv.amount_credited_minor);
  const stamp = Number(inv.stamp_duty_minor);
  const full = credited === 0 && amountMinor === total;
  if (!full && amountMinor > total - stamp - credited) return rejected(422, 'CREDIT_EXCEEDS_INVOICE', { maxMinor: Math.max(0, total - stamp - credited), fullMinor: credited === 0 ? total : null });
  const blocked = await issuanceRejection(tx, deps, now);
  if (blocked) return blocked;
  const gross = full ? amountMinor - stamp : amountMinor;
  const issued = await issueDocument(tx, deps, {
    tenantId,
    subscriptionId: inv.subscription_id,
    kind: 'credit_note',
    currency: inv.currency,
    lines: [{ kind: 'refund', description: `Avoir sur la facture ${inv.number} — ${reason}`, unitPriceMinor: 0, grossMinor: gross }],
    now,
    dueAt: null,
    correctsInvoiceId: inv.id,
    stampDutyMinor: full ? stamp : 0,
    ...(snapshotOf(inv.billing_snapshot).plan ? { plan: snapshotOf(inv.billing_snapshot).plan! } : {}),
    extra: { reason },
  });
  if (issued.kind === 'rejected') return issued;
  await tx.updateTable('invoices').set({ amount_credited_minor: credited + amountMinor }).where('tenant_id', '=', tenantId).where('id', '=', inv.id).execute();
  await deps.jobs?.enqueue(tx, 'billing.render_invoice', { tenantId, invoiceId: issued.body.id });
  return ok({ id: issued.body.id, number: issued.body.number });
}

export async function createCreditNote(deps: Pick<BillingDeps, 'db' | 'allowUnconfirmedTax' | 'jobs'>, userId: string, body: { invoiceId: string; amountMinor: number; reason: string }): Promise<Outcome<unknown>> {
  const head = await deps.db.selectFrom('invoices').select(['tenant_id']).where('id', '=', body.invoiceId).executeTakeFirst();
  if (!head) return rejected(404, 'INVOICE_NOT_FOUND');
  return withTenantTx(deps.db, pctx(head.tenant_id, userId), async (tx, now) => {
    await tx.selectFrom('tenants').select('id').where('id', '=', head.tenant_id).forKeyShare().executeTakeFirstOrThrow();
    const cn = await issueCreditNote(tx, deps, body.invoiceId, head.tenant_id, body.amountMinor, body.reason, now);
    if (cn.kind === 'rejected') return cn;
    await recordAudit(tx, { tenantId: head.tenant_id, actorType: 'platform', actorUserId: userId, action: 'billing.credit_note_issued', targetType: 'invoice', targetId: cn.body.id, reason: body.reason, metadata: { number: cn.body.number, invoiceId: body.invoiceId, amountMinor: body.amountMinor } });
    return ok(cn.body, 201);
  });
}

// ───────────────────────────── payments (A-07) ─────────────────────────────

type PaymentRow = Selectable<Database['payments']>;
export const paymentView = (p: PaymentRow) => ({
  id: p.id,
  invoiceId: p.invoice_id,
  method: p.method,
  provider: p.provider,
  providerRef: p.provider_payment_ref,
  reference: p.manual_reference,
  amountMinor: Number(p.amount_minor),
  refundedMinor: Number(p.refunded_minor),
  currency: p.currency,
  status: p.status,
  failureReason: p.failure_reason,
  receivedAt: p.received_at,
  succeededAt: p.succeeded_at,
  createdAt: p.created_at,
});

export async function listPayments(deps: Pick<BillingDeps, 'db'>, q: { status?: string | undefined; tenantId?: string | undefined; limit: number; cursor?: string | undefined }) {
  let query = deps.db
    .selectFrom('payments as p')
    .innerJoin('invoices as i', 'i.id', 'p.invoice_id')
    .innerJoin('tenants as t', 't.id', 'p.tenant_id')
    .selectAll('p')
    .select(['i.number as invoice_number', 't.name as tenant_name', 't.slug']);
  if (q.status) query = query.where('p.status', '=', q.status as never);
  if (q.tenantId) query = query.where('p.tenant_id', '=', q.tenantId);
  const c = cursorFilter(q.cursor);
  if (c) query = query.where((eb) => eb.or([eb('p.created_at', '<', c.at), eb.and([eb('p.created_at', '=', c.at), eb('p.id', '<', c.id)])]));
  const rows = await query.orderBy('p.created_at', 'desc').orderBy('p.id', 'desc').limit(q.limit + 1).execute();
  const page = rows.slice(0, q.limit);
  const last = page[page.length - 1];
  const refunds = page.length ? await deps.db.selectFrom('refunds as r').innerJoin('invoices as cn', 'cn.id', 'r.credit_note_id').select(['r.payment_id', 'r.amount_minor', 'r.method', 'r.status', 'r.reason', 'r.created_at', 'cn.number as credit_note_number']).where('r.payment_id', 'in', page.map((p) => p.id)).execute() : [];
  return ok({
    items: page.map((p) => ({
      ...paymentView(p),
      invoiceNumber: p.invoice_number,
      tenant: { id: p.tenant_id, name: p.tenant_name, slug: p.slug },
      refunds: refunds.filter((r) => r.payment_id === p.id).map((r) => ({ amountMinor: Number(r.amount_minor), method: r.method, status: r.status, reason: r.reason, createdAt: r.created_at, creditNoteNumber: r.credit_note_number })),
    })),
    nextCursor: rows.length > q.limit && last ? cursorOf(last.created_at, last.id) : null,
  });
}

export interface ManualPaymentBody {
  invoiceId: string;
  amountMinor: number;
  method: 'manual_transfer' | 'manual_cash' | 'manual_cheque';
  reference: string;
  receivedAt: string;
}

/**
 * Records a manual payment and settles it, inside the caller's tenant transaction (shared by
 * POST /platform/payments/manual and confirming a payment report, ADR 0022). Refusals happen before any write.
 */
export async function recordManualPaymentTx(
  tx: Tx,
  deps: Pick<BillingDeps, 'jobs' | 'logger'>,
  input: { userId: string; tenantId: string; currency: string; body: ManualPaymentBody; now: Date },
): Promise<Outcome<{ paymentId: string; result: SettleResult }>> {
  const { userId, tenantId, body, now } = input;
  const reference = body.reference.trim();
  const dup = await tx.selectFrom('payments').select('id').where('tenant_id', '=', tenantId).where('method', '=', body.method).where('manual_reference', '=', reference).executeTakeFirst();
  if (dup) return rejected(409, 'PAYMENT_REFERENCE_EXISTS', { paymentId: dup.id });
  const inv = await tx.selectFrom('invoices').select(['status']).where('tenant_id', '=', tenantId).where('id', '=', body.invoiceId).executeTakeFirstOrThrow();
  if (!['issued', 'uncollectible'].includes(inv.status)) return rejected(409, 'INVOICE_NOT_OPEN', { status: inv.status });
  const paymentId = uuidv7();
  const receivedAt = new Date(body.receivedAt);
  await tx
    .insertInto('payments')
    .values({ id: paymentId, tenant_id: tenantId, invoice_id: body.invoiceId, method: body.method, manual_reference: reference, amount_minor: body.amountMinor, currency: input.currency, received_at: receivedAt, recorded_by_user_id: userId })
    .execute();
  await recordAudit(tx, { tenantId, actorType: 'platform', actorUserId: userId, action: 'billing.manual_payment_recorded', targetType: 'payment', targetId: paymentId, metadata: { method: body.method, reference, amountMinor: body.amountMinor, receivedAt: body.receivedAt } });
  const result = await settlePayment(tx, deps, { tenantId, paymentId, observed: { amountMinor: body.amountMinor, currency: input.currency, paidAt: receivedAt }, now, actor: { type: 'platform', userId } });
  return ok({ paymentId, result }, 201);
}

/** POST /platform/payments/manual (§15.7): the same activation transaction as a verified gateway payment. */
export async function recordManualPayment(deps: Pick<BillingDeps, 'db' | 'jobs' | 'logger'>, userId: string, body: ManualPaymentBody): Promise<Outcome<{ paymentId: string; result: SettleResult }>> {
  const head = await deps.db.selectFrom('invoices').select(['tenant_id', 'document_type', 'currency']).where('id', '=', body.invoiceId).executeTakeFirst();
  if (!head || head.document_type !== 'invoice') return rejected(404, 'INVOICE_NOT_FOUND');
  try {
    return await withTenantTx(deps.db, pctx(head.tenant_id, userId), (tx, now) => recordManualPaymentTx(tx, deps, { userId, tenantId: head.tenant_id, currency: head.currency, body, now }));
  } catch (err) {
    if (uniqueViolation(err) === 'payments_manual_ref') return rejected(409, 'PAYMENT_REFERENCE_EXISTS');
    throw err;
  }
}

export interface RefundBody {
  amountMinor: number;
  reason: string;
  method: 'provider' | 'manual_transfer' | 'manual_cash';
}

/**
 * POST /platform/payments/{id}/refund (TOTP re-auth, §15.7): credit note in the CN series, refund row,
 * payment and invoice amounts. Never touches loyalty data or the tenant status.
 */
export async function refundPayment(deps: Pick<BillingDeps, 'db' | 'provider' | 'allowUnconfirmedTax' | 'jobs'>, userId: string, paymentId: string, body: RefundBody): Promise<Outcome<unknown>> {
  const head = await deps.db.selectFrom('payments').select(['tenant_id', 'invoice_id']).where('id', '=', paymentId).executeTakeFirst();
  if (!head) return rejected(404, 'PAYMENT_NOT_FOUND');
  const sub = await deps.db.selectFrom('invoices').select('subscription_id').where('id', '=', head.invoice_id).executeTakeFirstOrThrow();
  return withTenantTx(deps.db, pctx(head.tenant_id, userId), async (tx, now) => {
    // L1 → subscription → invoice (in issueCreditNote) → payment.
    await tx.selectFrom('tenants').select('id').where('id', '=', head.tenant_id).forKeyShare().executeTakeFirstOrThrow();
    await tx.selectFrom('subscriptions').select('id').where('id', '=', sub.subscription_id).forUpdate().executeTakeFirstOrThrow();
    await tx.selectFrom('invoices').select('id').where('id', '=', head.invoice_id).forUpdate().executeTakeFirstOrThrow();
    const p = await tx.selectFrom('payments').selectAll().where('id', '=', paymentId).forUpdate().executeTakeFirstOrThrow();
    if (!['succeeded', 'partially_refunded'].includes(p.status)) return rejected(409, 'PAYMENT_NOT_REFUNDABLE', { status: p.status });
    const refundable = Number(p.amount_minor) - Number(p.refunded_minor);
    if (body.amountMinor > refundable) return rejected(422, 'REFUND_EXCEEDS_AMOUNT', { maxMinor: refundable });
    if (body.method === 'provider' && (p.method !== 'gateway' || !deps.provider?.refund || deps.provider.id !== p.provider)) return rejected(422, 'REFUND_NOT_APPLICABLE', { reason: 'provider_refund_unavailable' });
    const cn = await issueCreditNote(tx, deps, head.invoice_id, head.tenant_id, body.amountMinor, body.reason, now);
    if (cn.kind === 'rejected') return cn;
    const providerRef = body.method === 'provider' ? (await deps.provider!.refund!(p.provider_payment_ref!, body.amountMinor)).refundRef : null;
    const refundId = uuidv7();
    await tx
      .insertInto('refunds')
      .values({ id: refundId, tenant_id: head.tenant_id, payment_id: paymentId, credit_note_id: cn.body.id, amount_minor: body.amountMinor, method: body.method, provider_refund_ref: providerRef, status: 'succeeded', reason: body.reason, created_by_user_id: userId, completed_at: now })
      .execute();
    const refunded = Number(p.refunded_minor) + body.amountMinor;
    await tx.updateTable('payments').set({ refunded_minor: refunded, status: refunded === Number(p.amount_minor) ? 'refunded' : 'partially_refunded' }).where('id', '=', paymentId).execute();
    await recordAudit(tx, { tenantId: head.tenant_id, actorType: 'platform', actorUserId: userId, action: 'billing.refund_created', targetType: 'payment', targetId: paymentId, reason: body.reason, metadata: { amountMinor: body.amountMinor, method: body.method, creditNoteNumber: cn.body.number } });
    return ok({ refundId, creditNoteId: cn.body.id, creditNoteNumber: cn.body.number }, 201);
  });
}

// ───────────────────────────── payment events ─────────────────────────────

export async function listPaymentEvents(deps: Pick<BillingDeps, 'db'>, q: { verification?: string | undefined; limit: number; cursor?: string | undefined }) {
  let query = deps.db.selectFrom('payment_events').select(['id', 'provider', 'dedupe_key', 'received_at', 'provider_ref', 'verification', 'payment_id', 'tenant_id', 'processing_attempts', 'processed_at', 'error']);
  if (q.verification) query = query.where('verification', '=', q.verification as never);
  const c = cursorFilter(q.cursor);
  if (c) query = query.where((eb) => eb.or([eb('received_at', '<', c.at), eb.and([eb('received_at', '=', c.at), eb('id', '<', c.id)])]));
  const rows = await query.orderBy('received_at', 'desc').orderBy('id', 'desc').limit(q.limit + 1).execute();
  const page = rows.slice(0, q.limit);
  const last = page[page.length - 1];
  return ok({
    items: page.map((e) => ({ id: e.id, provider: e.provider, receivedAt: e.received_at, providerRef: e.provider_ref, verification: e.verification, paymentId: e.payment_id, tenantId: e.tenant_id, attempts: e.processing_attempts, processedAt: e.processed_at, error: e.error })),
    nextCursor: rows.length > q.limit && last ? cursorOf(last.received_at, last.id) : null,
  });
}

/** POST /platform/payment-events/{id}/reprocess: queued for the worker (which holds the gateway secrets). */
export async function reprocessPaymentEvent(deps: Pick<BillingDeps, 'db' | 'jobs'>, userId: string, id: string): Promise<Outcome<unknown>> {
  const ev = await deps.db.selectFrom('payment_events').select(['id', 'tenant_id']).where('id', '=', id).executeTakeFirst();
  if (!ev) return rejected(404, 'PAYMENT_EVENT_NOT_FOUND');
  await deps.db.transaction().execute(async (tx) => {
    await deps.jobs?.enqueue(tx, 'billing.process_payment_event', { eventId: id, force: true });
    await platformAudit(tx, userId, 'billing.payment_event_reprocessed', 'payment_event', id, { tenantId: ev.tenant_id });
  });
  return ok({ id, queued: true }, 202);
}

/** Test and worker helper re-export. */
export { processPaymentEvent };
