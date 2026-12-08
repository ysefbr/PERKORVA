import type { Selectable, Transaction } from 'kysely';
import { ok, prorate, rejected, taxRuleOn, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import type { Database, SubscriptionsTable } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { ProblemError } from '../../core/http/problem.js';
import { idempotent } from '../../core/idempotency/idempotency.js';
import { uuidv7 } from '../../core/ids.js';
import { effectiveEntitlements, limitOf } from '../../core/tenancy/entitlements.js';
import { isOutcome, lockTenant } from '../../core/tenancy/locks.js';
import type { TenantContext } from '../../core/tenancy/index.js';
import type { BillingDeps } from './activation.js';
import { issuanceBlockers, issuanceRejection, issueDocument, openInvoices, snapshotOf, voidInvoice, type PlanSnapshot } from './documents.js';
import { renderInvoicePdf } from './invoice-pdf.js';
import { latestReports } from './report-views.js';
import { addDays, addInterval, billingSettings, TRIAL_PLAN_CODE, tunisDate } from './settings.js';
import { checkDowngrade, currentUsage, earningModelInUse, LIMIT_KEYS, planEntitlements } from './usage.js';

/** Tenant billing (plan §15, §19.8, B-16). Every write locks L1 then the subscription (L7 order). */
type Tx = Transaction<Database>;
type Sub = Selectable<SubscriptionsTable>;
type Interval = 'month' | 'year';

const LIVE = ['trialing', 'active', 'past_due', 'suspended'] as const;
const ctx = (t: TenantContext, userId: string) => ({ tenantId: t.tenantId, userId, actorType: 'user' as const });
const n = (v: string | number | null | undefined) => (v === null || v === undefined ? null : Number(v));

export async function planByCode(tx: Tx, code: string, publicOnly = false) {
  let q = tx.selectFrom('plans').selectAll().where('code', '=', code).where('status', '=', 'active');
  if (publicOnly) q = q.where('is_public', '=', true);
  return q.executeTakeFirst();
}

export function planSnapshot(plan: { id: string; code: string; name: string; price_monthly_minor: string | null; price_annual_minor: string | null }, interval: Interval): PlanSnapshot | null {
  const price = interval === 'month' ? plan.price_monthly_minor : plan.price_annual_minor;
  if (price === null) return null;
  return { id: plan.id, code: plan.code, name: plan.name, interval, priceMinor: Number(price) };
}

const intervalLabel = (i: Interval) => (i === 'month' ? 'mensuel' : 'annuel');
export const subscriptionLine = (p: PlanSnapshot, start?: Date | null, end?: Date | null) => ({
  kind: 'subscription' as const,
  description: `Abonnement ${p.name} (${intervalLabel(p.interval)})`,
  unitPriceMinor: p.priceMinor,
  periodStart: start ?? null,
  periodEnd: end ?? null,
});

async function liveSubscription(tx: Tx, tenantId: string, lock = false): Promise<Sub | undefined> {
  const q = tx.selectFrom('subscriptions').selectAll().where('tenant_id', '=', tenantId).where('status', 'in', LIVE);
  return lock ? q.forUpdate().executeTakeFirst() : q.executeTakeFirst();
}

async function incompleteSubscription(tx: Tx, tenantId: string, lock = false): Promise<Sub | undefined> {
  const q = tx.selectFrom('subscriptions').selectAll().where('tenant_id', '=', tenantId).where('status', '=', 'incomplete');
  return lock ? q.forUpdate().executeTakeFirst() : q.executeTakeFirst();
}

/** Issues the first-period invoice of a subscription (trial conversion, first purchase, reactivation). */
export async function issueFirstPeriodInvoice(tx: Tx, deps: Pick<BillingDeps, 'allowUnconfirmedTax' | 'jobs'>, tenantId: string, sub: Sub, plan: PlanSnapshot, now: Date, dueAt: Date) {
  const issued = await issueDocument(tx, deps, {
    tenantId,
    subscriptionId: sub.id,
    kind: 'first_period',
    currency: sub.currency,
    lines: [subscriptionLine(plan)],
    now,
    dueAt,
    plan,
  });
  if (issued.kind === 'ok') await afterIssue(tx, deps, tenantId, issued.body.id);
  return issued;
}

/** After an invoice is issued: render the PDF and email the owner (§15.4 step 3), after COMMIT. */
export async function afterIssue(tx: Tx, deps: Pick<BillingDeps, 'jobs'>, tenantId: string, invoiceId: string): Promise<void> {
  await deps.jobs?.enqueue(tx, 'billing.render_invoice', { tenantId, invoiceId });
  await deps.jobs?.enqueue(tx, 'billing.notify', { tenantId, kind: 'invoice_issued', invoiceId });
}

// ───────────────────────────── reads ─────────────────────────────

export async function getSubscription(deps: BillingDeps, t: TenantContext, userId: string) {
  return withTenantTx(deps.db, ctx(t, userId), async (tx, now) => {
    const tenant = await tx.selectFrom('tenants').select(['status', 'trial_ends_at', 'grace_ends_at']).where('id', '=', t.tenantId).executeTakeFirstOrThrow();
    const sub =
      (await liveSubscription(tx, t.tenantId)) ??
      (await incompleteSubscription(tx, t.tenantId)) ??
      (await tx.selectFrom('subscriptions').selectAll().where('tenant_id', '=', t.tenantId).orderBy('created_at', 'desc').executeTakeFirst());
    const plan = sub ? await tx.selectFrom('plans').selectAll().where('id', '=', sub.plan_id).executeTakeFirstOrThrow() : null;
    const pending = sub?.pending_plan_id ? await tx.selectFrom('plans').select(['code', 'name']).where('id', '=', sub.pending_plan_id).executeTakeFirst() : null;
    const ent = await effectiveEntitlements(tx, t.tenantId, now);
    const usage = await currentUsage(tx, t.tenantId);
    const open = sub ? await openInvoices(tx, t.tenantId, sub.id) : [];
    const payments = await tx
      .selectFrom('payments')
      .innerJoin('invoices as i', (j) => j.onRef('i.id', '=', 'payments.invoice_id').onRef('i.tenant_id', '=', 'payments.tenant_id'))
      .select(['payments.id', 'payments.status', 'payments.method', 'payments.amount_minor', 'payments.currency', 'payments.created_at', 'payments.succeeded_at', 'i.number as invoice_number'])
      .where('payments.tenant_id', '=', t.tenantId)
      .orderBy('payments.created_at', 'desc')
      .limit(5)
      .execute();
    const settings = await billingSettings(tx);
    const reports = await latestReports(tx, t.tenantId, open.map((i) => i.id));
    return ok({
      tenantStatus: tenant.status,
      graceEndsAt: tenant.grace_ends_at,
      subscription: sub
        ? {
            id: sub.id,
            status: sub.status,
            interval: sub.billing_interval,
            priceMinor: Number(sub.price_minor),
            currency: sub.currency,
            trialEndsAt: sub.trial_ends_at,
            currentPeriodStart: sub.current_period_start,
            currentPeriodEnd: sub.current_period_end,
            cancelAtPeriodEnd: sub.cancel_at_period_end,
            graceEndsAt: sub.grace_ends_at,
            pendingChange: pending ? { planCode: pending.code, planName: pending.name, interval: sub.pending_interval } : null,
          }
        : null,
      plan: plan ? { code: plan.code, name: plan.name, prices: { month: n(plan.price_monthly_minor), year: n(plan.price_annual_minor) }, currency: plan.currency } : null,
      entitlements: ent.values,
      usage: Object.fromEntries(LIMIT_KEYS.map((k) => [k.replace('_limit', ''), { current: usage[k], limit: limitOf(ent, k) }])),
      earningModels: { allowed: Array.isArray(ent.values.earning_models) ? ent.values.earning_models : [], inUse: await earningModelInUse(tx, t.tenantId) },
      openInvoices: open.map((i) => ({
        id: i.id,
        number: i.number,
        kind: snapshotOf(i.billing_snapshot).kind,
        totalMinor: Number(i.total_minor),
        amountDueMinor: Number(i.total_minor) - Number(i.amount_paid_minor),
        currency: i.currency,
        dueAt: i.due_at,
        issuedAt: i.issued_at,
        report: reports.get(i.id) ?? null,
      })),
      recentPayments: payments.map((p) => ({
        id: p.id,
        status: p.status,
        method: p.method,
        amountMinor: Number(p.amount_minor),
        currency: p.currency,
        createdAt: p.created_at,
        succeededAt: p.succeeded_at,
        invoiceNumber: p.invoice_number,
      })),
      gatewayAvailable: deps.provider !== null && settings.gatewayEnabled,
      invoicesBlocked: issuanceBlockers(taxRuleOn(settings.taxRules, tunisDate(now)), settings.seller).length > 0 && !deps.allowUnconfirmedTax,
      specimenInvoices: deps.allowUnconfirmedTax && issuanceBlockers(taxRuleOn(settings.taxRules, tunisDate(now)), settings.seller).length > 0,
    });
  });
}

const cursorOf = (at: Date | null, id: string) => Buffer.from(`${(at ?? new Date(0)).toISOString()}|${id}`).toString('base64url');
function parseCursor(c: string | undefined): { at: Date; id: string } | null {
  if (!c) return null;
  const [at, id] = Buffer.from(c, 'base64url').toString().split('|');
  const d = new Date(at ?? '');
  return Number.isNaN(d.getTime()) || !id ? null : { at: d, id };
}

export function invoiceView(i: Selectable<Database['invoices']>, correctsNumber?: string | null) {
  const snap = snapshotOf(i.billing_snapshot);
  return {
    id: i.id,
    number: i.number,
    documentType: i.document_type,
    kind: snap.kind,
    specimen: snap.specimen,
    status: i.status,
    currency: i.currency,
    subtotalMinor: Number(i.subtotal_minor),
    taxMinor: Number(i.tax_minor),
    stampDutyMinor: Number(i.stamp_duty_minor),
    totalMinor: Number(i.total_minor),
    amountPaidMinor: Number(i.amount_paid_minor),
    amountCreditedMinor: Number(i.amount_credited_minor),
    periodStart: i.period_start,
    periodEnd: i.period_end,
    issuedAt: i.issued_at,
    dueAt: i.due_at,
    paidAt: i.paid_at,
    voidedAt: i.voided_at,
    voidReason: i.void_reason,
    correctsInvoiceId: i.corrects_invoice_id,
    correctsNumber: correctsNumber ?? null,
    planName: snap.plan?.name ?? null,
  };
}

export async function listInvoices(deps: BillingDeps, t: TenantContext, userId: string, q: { cursor?: string | undefined; limit: number }) {
  return withTenantTx(deps.db, ctx(t, userId), async (tx) => {
    let query = tx.selectFrom('invoices').selectAll().where('tenant_id', '=', t.tenantId).where('status', '!=', 'draft');
    const c = parseCursor(q.cursor);
    if (c) query = query.where((eb) => eb.or([eb('issued_at', '<', c.at), eb.and([eb('issued_at', '=', c.at), eb('id', '<', c.id)])]));
    const rows = await query.orderBy('issued_at', 'desc').orderBy('id', 'desc').limit(q.limit + 1).execute();
    const page = rows.slice(0, q.limit);
    const corrected = page.filter((r) => r.corrects_invoice_id).map((r) => r.corrects_invoice_id!);
    const numbers = corrected.length ? await tx.selectFrom('invoices').select(['id', 'number']).where('tenant_id', '=', t.tenantId).where('id', 'in', corrected).execute() : [];
    const byId = new Map(numbers.map((r) => [r.id, r.number]));
    const last = page[page.length - 1];
    return ok({ items: page.map((r) => invoiceView(r, r.corrects_invoice_id ? byId.get(r.corrects_invoice_id) : null)), nextCursor: rows.length > q.limit && last ? cursorOf(last.issued_at, last.id) : null });
  });
}

export async function listPayments(deps: BillingDeps, t: TenantContext, userId: string, q: { cursor?: string | undefined; limit: number }) {
  return withTenantTx(deps.db, ctx(t, userId), async (tx) => {
    let query = tx
      .selectFrom('payments as p')
      .innerJoin('invoices as i', (j) => j.onRef('i.id', '=', 'p.invoice_id').onRef('i.tenant_id', '=', 'p.tenant_id'))
      .select(['p.id', 'p.invoice_id', 'i.number as invoice_number', 'p.method', 'p.status', 'p.amount_minor', 'p.refunded_minor', 'p.currency', 'p.manual_reference', 'p.created_at', 'p.succeeded_at', 'p.received_at'])
      .where('p.tenant_id', '=', t.tenantId);
    const c = parseCursor(q.cursor);
    if (c) query = query.where((eb) => eb.or([eb('p.created_at', '<', c.at), eb.and([eb('p.created_at', '=', c.at), eb('p.id', '<', c.id)])]));
    const rows = await query.orderBy('p.created_at', 'desc').orderBy('p.id', 'desc').limit(q.limit + 1).execute();
    const page = rows.slice(0, q.limit);
    const last = page[page.length - 1];
    return ok({
      items: page.map((p) => ({
        id: p.id,
        invoiceId: p.invoice_id,
        invoiceNumber: p.invoice_number,
        method: p.method,
        status: p.status,
        amountMinor: Number(p.amount_minor),
        refundedMinor: Number(p.refunded_minor),
        currency: p.currency,
        reference: p.manual_reference,
        createdAt: p.created_at,
        succeededAt: p.succeeded_at,
        receivedAt: p.received_at,
      })),
      nextCursor: rows.length > q.limit && last ? cursorOf(last.created_at, last.id) : null,
    });
  });
}

/** The stored PDF, rendered and stored on first request if the job has not run yet (§15.4). */
export async function invoicePdf(
  deps: Pick<BillingDeps, 'db' | 'store'>,
  txCtx: { tenantId: string; userId: string | null; actorType: 'user' | 'system' | 'platform' },
  invoiceId: string,
): Promise<Outcome<{ pdf: Buffer; filename: string }>> {
  const found = await withTenantTx(deps.db, txCtx, async (tx) => {
    const inv = await tx.selectFrom('invoices').selectAll().where('tenant_id', '=', txCtx.tenantId).where('id', '=', invoiceId).where('status', '!=', 'draft').executeTakeFirst();
    if (!inv) return null;
    const lines = await tx.selectFrom('invoice_lines').selectAll().where('tenant_id', '=', txCtx.tenantId).where('invoice_id', '=', inv.id).orderBy('line_no').execute();
    const corrects = inv.corrects_invoice_id ? await tx.selectFrom('invoices').select('number').where('tenant_id', '=', txCtx.tenantId).where('id', '=', inv.corrects_invoice_id).executeTakeFirst() : undefined;
    return { inv, lines, correctsNumber: corrects?.number ?? null };
  });
  if (!found) return rejected(404, 'INVOICE_NOT_FOUND');
  const filename = `${found.inv.number}.pdf`;
  if (found.inv.pdf_object_key) {
    const stored = await deps.store.get(found.inv.pdf_object_key);
    if (stored) return ok({ pdf: stored, filename });
  }
  const { pdf } = renderInvoicePdf(found.inv, found.lines, { correctsNumber: found.correctsNumber });
  const key = `invoices/${txCtx.tenantId}/${found.inv.id}.pdf`;
  await deps.store.put(key, pdf, 'application/pdf');
  await withTenantTx(deps.db, txCtx, (tx) =>
    tx.updateTable('invoices').set({ pdf_object_key: key }).where('tenant_id', '=', txCtx.tenantId).where('id', '=', found.inv.id).where('pdf_object_key', 'is', null).execute(),
  );
  return ok({ pdf, filename });
}

// ───────────────────────────── checkout ─────────────────────────────

export interface CheckoutBody {
  invoiceId?: string | undefined;
  planCode?: string | undefined;
  interval?: Interval | undefined;
  method: 'gateway' | 'manual_transfer';
}

/** Step 1 of checkout: the invoice to pay — an open one, or a first-period invoice issued now. */
async function invoiceToPay(tx: Tx, deps: BillingDeps, t: TenantContext, userId: string, body: CheckoutBody, now: Date): Promise<Outcome<{ id: string }>> {
  const locked = await lockTenant(tx, t.tenantId, 'billing');
  if (isOutcome(locked)) return locked;
  if (body.invoiceId) {
    const inv = await tx
      .selectFrom('invoices')
      .select(['id', 'status', 'document_type', 'subscription_id', 'period_end', 'billing_snapshot'])
      .where('tenant_id', '=', t.tenantId)
      .where('id', '=', body.invoiceId)
      .executeTakeFirst();
    if (!inv || inv.document_type !== 'invoice') return rejected(404, 'INVOICE_NOT_FOUND');
    if (!['issued', 'uncollectible'].includes(inv.status)) return rejected(409, 'INVOICE_NOT_OPEN', { status: inv.status });
    const snap = snapshotOf(inv.billing_snapshot);
    if (snap.kind === 'upgrade') {
      const sub = await liveSubscription(tx, t.tenantId, true);
      if (!sub || sub.id !== inv.subscription_id || sub.status !== 'active' || (inv.period_end && inv.period_end.getTime() !== sub.current_period_end.getTime())) {
        return rejected(409, 'INVOICE_NOT_OPEN', { status: inv.status, reason: 'upgrade_expired' });
      }
    }
    return ok({ id: inv.id });
  }
  const settings = await billingSettings(tx);
  const due = addDays(now, settings.checkoutDueDays);
  const blocked = await issuanceRejection(tx, deps, now);
  if (blocked) return blocked;
  const planRow = await planByCode(tx, body.planCode!, true);
  const plan = planRow ? planSnapshot(planRow, body.interval!) : null;
  if (!planRow || !plan) return rejected(404, 'PLAN_NOT_FOUND');

  const live = await liveSubscription(tx, t.tenantId, true);
  // After the Trial plan ended (overdue or suspended) there is no invoice yet: the owner chooses a plan (ADR 0023).
  const fromTrialPlan = live ? (await tx.selectFrom('plans').select('code').where('id', '=', live.plan_id).executeTakeFirstOrThrow()).code === TRIAL_PLAN_CODE : false;
  if (live && live.status !== 'trialing' && !(fromTrialPlan && !(await openInvoices(tx, t.tenantId, live.id)).length)) {
    // Active, past due or suspended: pay what is open; plan changes go through change-plan.
    const open = await openInvoices(tx, t.tenantId, live.id);
    if (!open.length) return rejected(409, 'INVALID_TRANSITION', { reason: 'nothing_to_pay' });
    return ok({ id: open[0]!.id });
  }
  const sub = live ?? (await incompleteSubscription(tx, t.tenantId, true));
  const downgrade = await checkDowngrade(tx, t.tenantId, await planEntitlements(tx, plan.id, sub?.entitlement_overrides ?? {}, sub?.overrides_expire_at ?? null, now));
  if (downgrade) return downgrade;

  let target: Sub;
  if (sub) {
    const changed = sub.plan_id !== plan.id || sub.billing_interval !== plan.interval;
    if (changed) {
      for (const inv of await openInvoices(tx, t.tenantId, sub.id, 'first_period')) await voidInvoice(tx, t.tenantId, inv.id, 'plan changed before payment', now);
      target = await tx
        .updateTable('subscriptions')
        .set({ plan_id: plan.id, billing_interval: plan.interval, price_minor: plan.priceMinor })
        .where('tenant_id', '=', t.tenantId)
        .where('id', '=', sub.id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'subscription.plan_changed', targetType: 'subscription', targetId: sub.id, metadata: { planCode: plan.code, interval: plan.interval, at: 'checkout' } });
    } else target = sub;
    const open = await openInvoices(tx, t.tenantId, target.id, 'first_period');
    if (open.length) return ok({ id: open[0]!.id });
  } else {
    // First purchase without trial, or reactivation after cancellation (§15.9): a new subscription row.
    if (!['pending', 'cancelled'].includes(locked.status)) return rejected(409, 'INVALID_TRANSITION', { reason: 'no_subscription' });
    target = await tx
      .insertInto('subscriptions')
      .values({
        id: uuidv7(),
        tenant_id: t.tenantId,
        plan_id: plan.id,
        status: 'incomplete',
        billing_interval: plan.interval,
        price_minor: plan.priceMinor,
        currency: planRow.currency,
        current_period_start: now,
        current_period_end: addInterval(now, plan.interval),
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'subscription.created', targetType: 'subscription', targetId: target.id, metadata: { planCode: plan.code, interval: plan.interval } });
  }
  const issued = await issueFirstPeriodInvoice(tx, deps, t.tenantId, target, plan, now, due);
  if (issued.kind === 'rejected') return issued;
  return ok({ id: issued.body.id });
}

/** POST /t/{slug}/billing/checkout (IK, §15.6 step 1). The redirect never confirms a payment. */
export async function checkout(deps: BillingDeps, t: TenantContext, userId: string, key: string, body: CheckoutBody): Promise<Outcome<Record<string, unknown>>> {
  const step1 = await withTenantTx(deps.db, ctx(t, userId), async (tx, now) => {
    // ADR 0022: online payment is refused (before any invoice is issued) unless configured AND switched on.
    if (body.method === 'gateway' && (!deps.provider || !(await billingSettings(tx)).gatewayEnabled)) throw new ProblemError('GATEWAY_UNAVAILABLE');
    const inv = await invoiceToPay(tx, deps, t, userId, body, now);
    if (inv.kind === 'rejected') return inv;
    const row = await tx.selectFrom('invoices').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', inv.body.id).executeTakeFirstOrThrow();
    const bank = body.method === 'manual_transfer' ? (await billingSettings(tx)).bank : null;
    return ok({ invoice: row, bank });
  });
  if (step1.kind === 'rejected') return step1;
  const { invoice, bank } = step1.body;
  const amountDue = Number(invoice.total_minor) - Number(invoice.amount_paid_minor);
  if (body.method === 'manual_transfer') {
    return ok({ invoiceId: invoice.id, invoiceNumber: invoice.number, amountDueMinor: amountDue, currency: invoice.currency, reference: invoice.number, bankDetails: bank });
  }
  const provider = deps.provider;
  if (!provider) throw new ProblemError('GATEWAY_UNAVAILABLE');
  return withTenantTx(deps.db, ctx(t, userId), (tx) =>
    idempotent(tx, { tenantId: t.tenantId, key, membershipId: t.membershipId, endpoint: 'POST /t/{slug}/billing/checkout', request: body }, async () => {
      const paymentId = uuidv7();
      const created = await provider.createPayment({
        invoiceId: invoice.id,
        amountMinor: amountDue,
        currency: invoice.currency,
        returnUrl: `${deps.appUrl.replace(/\/$/, '')}/t/${t.slug}/billing/return?payment=${paymentId}`,
        webhookUrl: `${deps.apiUrl.replace(/\/$/, '')}/webhooks/payments/${provider.id}`,
      });
      await tx
        .insertInto('payments')
        .values({ id: paymentId, tenant_id: t.tenantId, invoice_id: invoice.id, method: 'gateway', provider: provider.id, provider_payment_ref: created.providerRef, amount_minor: amountDue, currency: invoice.currency })
        .execute();
      await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'billing.checkout_started', targetType: 'payment', targetId: paymentId, metadata: { invoiceNumber: invoice.number, amountMinor: amountDue } });
      return ok({ invoiceId: invoice.id, paymentId, redirectUrl: created.redirectUrl }, 201);
    }),
  );
}

// ───────────────────────────── plan changes ─────────────────────────────

/** POST /t/{slug}/billing/change-plan (§15.9): trial → immediate; upgrade → prorated invoice; else period end. */
export async function changePlan(deps: BillingDeps, t: TenantContext, userId: string, body: { planCode: string; interval: Interval }): Promise<Outcome<{ effective: 'immediate' | 'on_payment' | 'period_end'; invoiceId?: string }>> {
  return withTenantTx(deps.db, ctx(t, userId), async (tx, now): Promise<Outcome<{ effective: 'immediate' | 'on_payment' | 'period_end'; invoiceId?: string }>> => {
    const locked = await lockTenant(tx, t.tenantId, 'billing');
    if (isOutcome(locked)) return locked;
    const sub = (await liveSubscription(tx, t.tenantId, true)) ?? (await incompleteSubscription(tx, t.tenantId, true));
    if (!sub) return rejected(409, 'INVALID_TRANSITION', { reason: 'no_subscription' });
    const planRow = await planByCode(tx, body.planCode, true);
    const plan = planRow ? planSnapshot(planRow, body.interval) : null;
    if (!planRow || !plan) return rejected(404, 'PLAN_NOT_FOUND');
    if (planRow.currency !== sub.currency) return rejected(409, 'INVALID_TRANSITION', { reason: 'currency' });
    const audit = (action: string, metadata: Record<string, unknown>) =>
      recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action, targetType: 'subscription', targetId: sub.id, metadata: { planCode: plan.code, interval: plan.interval, ...metadata } });

    const same = sub.plan_id === plan.id && sub.billing_interval === plan.interval;
    if (same) {
      if (!sub.pending_plan_id) return rejected(409, 'INVALID_TRANSITION', { reason: 'same_plan' });
      await tx.updateTable('subscriptions').set({ pending_plan_id: null, pending_interval: null }).where('tenant_id', '=', t.tenantId).where('id', '=', sub.id).execute();
      await audit('subscription.plan_change_cancelled', {});
      return ok({ effective: 'period_end' as const });
    }
    const downgrade = await checkDowngrade(tx, t.tenantId, await planEntitlements(tx, plan.id, sub.entitlement_overrides, sub.overrides_expire_at, now));
    if (downgrade) return downgrade;

    if (sub.status === 'trialing' || sub.status === 'incomplete') {
      for (const inv of await openInvoices(tx, t.tenantId, sub.id, 'first_period')) await voidInvoice(tx, t.tenantId, inv.id, 'plan changed before payment', now);
      await tx.updateTable('subscriptions').set({ plan_id: plan.id, billing_interval: plan.interval, price_minor: plan.priceMinor, pending_plan_id: null, pending_interval: null }).where('tenant_id', '=', t.tenantId).where('id', '=', sub.id).execute();
      await audit('subscription.plan_changed', { from: sub.plan_id, at: sub.status });
      return ok({ effective: sub.status === 'trialing' ? ('immediate' as const) : ('on_payment' as const) });
    }
    if (sub.status !== 'active') return rejected(409, 'INVALID_TRANSITION', { reason: 'pay_open_invoice_first', status: sub.status });

    const oldPrice = Number(sub.price_minor);
    const periodSeconds = Math.floor((sub.current_period_end.getTime() - sub.current_period_start.getTime()) / 1000);
    const remaining = Math.max(0, Math.min(periodSeconds, Math.floor((sub.current_period_end.getTime() - now.getTime()) / 1000)));
    const isUpgrade = plan.interval === sub.billing_interval && plan.priceMinor > oldPrice && remaining > 0;
    if (isUpgrade) {
      const blocked = await issuanceRejection(tx, deps, now);
      if (blocked) return blocked;
      for (const inv of await openInvoices(tx, t.tenantId, sub.id, 'upgrade')) await voidInvoice(tx, t.tenantId, inv.id, 'replaced by a newer upgrade', now);
      const credit = prorate(oldPrice, remaining, periodSeconds);
      const charge = prorate(plan.priceMinor, remaining, periodSeconds);
      const settings = await billingSettings(tx);
      const oldPlan = await tx.selectFrom('plans').select('name').where('id', '=', sub.plan_id).executeTakeFirstOrThrow();
      const issued = await issueDocument(tx, deps, {
        tenantId: t.tenantId,
        subscriptionId: sub.id,
        kind: 'upgrade',
        currency: sub.currency,
        lines: [
          { kind: 'proration_credit', description: `Crédit au prorata — ${oldPlan.name}`, unitPriceMinor: -credit, periodStart: now, periodEnd: sub.current_period_end },
          { kind: 'proration_charge', description: `Changement de formule au prorata — ${plan.name}`, unitPriceMinor: charge, periodStart: now, periodEnd: sub.current_period_end },
        ],
        now,
        dueAt: new Date(Math.min(addDays(now, settings.checkoutDueDays).getTime(), sub.current_period_end.getTime())),
        periodStart: now,
        periodEnd: sub.current_period_end,
        plan,
        extra: { remainingSeconds: remaining, periodSeconds, fromPlanId: sub.plan_id },
      });
      if (issued.kind === 'rejected') return issued;
      await afterIssue(tx, deps, t.tenantId, issued.body.id);
      await audit('subscription.upgrade_invoiced', { invoiceNumber: issued.body.number, creditMinor: credit, chargeMinor: charge });
      return ok({ effective: 'on_payment' as const, invoiceId: issued.body.id });
    }
    // Downgrade or interval change: applied at period end (renewal) after a new usage check.
    await tx.updateTable('subscriptions').set({ pending_plan_id: plan.id, pending_interval: plan.interval }).where('tenant_id', '=', t.tenantId).where('id', '=', sub.id).execute();
    for (const inv of await openInvoices(tx, t.tenantId, sub.id, 'renewal')) await voidInvoice(tx, t.tenantId, inv.id, 'plan change scheduled', now);
    await audit('subscription.plan_change_scheduled', { effectiveAt: sub.current_period_end.toISOString() });
    return ok({ effective: 'period_end' as const });
  });
}

/** POST /t/{slug}/billing/cancel (re-auth): cancel at period end, resumable until then. */
export async function cancel(deps: BillingDeps, t: TenantContext, userId: string, body: { reason?: string | undefined }) {
  return withTenantTx(deps.db, ctx(t, userId), async (tx, now) => {
    const locked = await lockTenant(tx, t.tenantId, 'billing');
    if (isOutcome(locked)) return locked;
    const sub = await liveSubscription(tx, t.tenantId, true);
    if (!sub || sub.status !== 'active' || sub.cancel_at_period_end) return rejected(409, 'INVALID_TRANSITION', { status: sub?.status ?? null });
    await tx.updateTable('subscriptions').set({ cancel_at_period_end: true }).where('tenant_id', '=', t.tenantId).where('id', '=', sub.id).execute();
    for (const inv of await openInvoices(tx, t.tenantId, sub.id, 'renewal')) await voidInvoice(tx, t.tenantId, inv.id, 'subscription cancelled at period end', now);
    await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'subscription.cancel_scheduled', targetType: 'subscription', targetId: sub.id, ...(body.reason ? { reason: body.reason } : {}), metadata: { effectiveAt: sub.current_period_end.toISOString() } });
    return ok({ cancelAtPeriodEnd: true, effectiveAt: sub.current_period_end });
  });
}

export async function resume(deps: BillingDeps, t: TenantContext, userId: string) {
  return withTenantTx(deps.db, ctx(t, userId), async (tx, now) => {
    const locked = await lockTenant(tx, t.tenantId, 'billing');
    if (isOutcome(locked)) return locked;
    const sub = await liveSubscription(tx, t.tenantId, true);
    if (!sub || sub.status !== 'active' || !sub.cancel_at_period_end || sub.current_period_end <= now) return rejected(409, 'INVALID_TRANSITION', { status: sub?.status ?? null });
    await tx.updateTable('subscriptions').set({ cancel_at_period_end: false }).where('tenant_id', '=', t.tenantId).where('id', '=', sub.id).execute();
    await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'subscription.resumed', targetType: 'subscription', targetId: sub.id });
    return ok({ cancelAtPeriodEnd: false });
  });
}
