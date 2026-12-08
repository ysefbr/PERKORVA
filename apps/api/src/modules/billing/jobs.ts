import { sql, type Selectable, type Transaction } from 'kysely';
import type { Database, SubscriptionsTable } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { recordAudit } from '../../core/audit/audit.js';
import { uuidv7 } from '../../core/ids.js';
import type { EmailSender } from '../../core/email/email.js';
import { transitionTenant } from '../tenants/tenant-status.js';
import { settlePayment, type BillingDeps } from './activation.js';
import { issueDocument, openInvoices, voidInvoice } from './documents.js';
import type { PaymentProvider, RawWebhook } from './provider.js';
import { addDays, addHours, addInterval, billingSettings, TRIAL_PLAN_CODE } from './settings.js';
import { afterIssue, invoicePdf, issueFirstPeriodInvoice, planSnapshot, subscriptionLine } from './subscription.service.js';
import { checkDowngrade, planEntitlements } from './usage.js';

/**
 * Billing jobs (plan §14.4, §15.4–§15.6). The worker holds lp_app only: tenants are found through
 * SECURITY DEFINER resolvers, then every change runs in that tenant's RLS context.
 */
type Tx = Transaction<Database>;
type Sub = Selectable<SubscriptionsTable>;
const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });

// ───────────────────────────── webhooks ─────────────────────────────

const MAX_BODY = 100_000;

/**
 * Webhook ingestion (§15.6 step 2): minimal parse, durable insert with dedupe, enqueue, 200 —
 * duplicates too. Returns null when the notification cannot be parsed (400).
 */
export async function ingestWebhook(deps: Pick<BillingDeps, 'db' | 'jobs'>, provider: PaymentProvider, raw: RawWebhook): Promise<{ eventId: string | null; duplicate: boolean } | null> {
  if (raw.body.length > MAX_BODY) return null;
  const parsed = provider.parseNotification(raw);
  if (!parsed) return null;
  const headers = Object.fromEntries(provider.webhookHeaders.filter((h) => raw.headers[h] !== undefined).map((h) => [h, raw.headers[h]]));
  return deps.db.transaction().execute(async (tx) => {
    const inserted = await tx
      .insertInto('payment_events')
      .values({
        id: uuidv7(),
        provider: provider.id,
        dedupe_key: parsed.dedupeKey,
        http_method: raw.method,
        headers: JSON.stringify(headers),
        payload: JSON.stringify({ body: raw.body, query: raw.query }),
        provider_ref: parsed.providerRef,
      })
      .onConflict((oc) => oc.columns(['provider', 'dedupe_key']).doNothing())
      .returning('id')
      .executeTakeFirst();
    if (!inserted) return { eventId: null, duplicate: true };
    await deps.jobs?.enqueue(tx, 'billing.process_payment_event', { eventId: inserted.id });
    return { eventId: inserted.id, duplicate: false };
  });
}

export type EventOutcome = 'activated' | 'already_settled' | 'needs_review' | 'failed' | 'pending' | 'rejected' | 'unmatched' | 'skipped';

/**
 * Verification job (§15.6 step 3): signature (if the provider has one), ALWAYS a server-side status
 * fetch, tenant resolution through `resolve_payment_reference`, then the activation transaction.
 */
export async function processPaymentEvent(deps: BillingDeps, eventId: string, opts: { force?: boolean } = {}): Promise<EventOutcome> {
  const ev = await deps.db.selectFrom('payment_events').selectAll().where('id', '=', eventId).executeTakeFirst();
  if (!ev || (ev.processed_at && !opts.force)) return 'skipped';
  await deps.db.updateTable('payment_events').set({ processing_attempts: sql`processing_attempts + 1` }).where('id', '=', eventId).execute();
  const finish = (verification: 'pending' | 'verified' | 'rejected' | 'unmatched', extra: { error?: string | null; tenant_id?: string; payment_id?: string } = {}) =>
    deps.db.updateTable('payment_events').set({ verification, processed_at: new Date(), error: extra.error ?? null, ...(extra.tenant_id ? { tenant_id: extra.tenant_id, payment_id: extra.payment_id! } : {}) }).where('id', '=', eventId).execute();

  const provider = deps.provider;
  if (!provider || provider.id !== ev.provider) {
    await deps.db.updateTable('payment_events').set({ error: 'provider not configured' }).where('id', '=', eventId).execute();
    throw new Error(`payment provider ${ev.provider} not configured`);
  }
  const stored = ev.payload as { body: string; query: Record<string, string> };
  const raw: RawWebhook = { method: ev.http_method, headers: ev.headers as Record<string, string>, body: stored.body, query: stored.query };
  if (provider.verifySignature && !provider.verifySignature(raw)) {
    await finish('rejected', { error: 'signature' });
    deps.logger?.warn({ eventId }, 'payment webhook rejected: bad signature');
    return 'rejected';
  }
  if (!ev.provider_ref) {
    await finish('unmatched', { error: 'no reference' });
    deps.logger?.error({ eventId }, 'ALERT billing: payment webhook without reference');
    return 'unmatched';
  }
  const { rows } = await sql<{ tenant_id: string; payment_id: string }>`select * from resolve_payment_reference(${ev.provider}, ${ev.provider_ref})`.execute(deps.db);
  const match = rows[0];
  if (!match) {
    await finish('unmatched', { error: 'unknown reference' });
    deps.logger?.error({ eventId, provider: ev.provider }, 'ALERT billing: unmatched payment reference');
    return 'unmatched';
  }
  const outcome = await verifyAndSettle(deps, provider, match.tenant_id, match.payment_id, ev.provider_ref);
  await finish(outcome === 'pending' ? 'pending' : 'verified', { tenant_id: match.tenant_id, payment_id: match.payment_id, error: outcome === 'pending' ? 'status pending at provider' : null });
  return outcome;
}

/** fetchStatus, then settle or fail the payment. Shared by the webhook job and reconciliation. */
async function verifyAndSettle(deps: BillingDeps, provider: PaymentProvider, tenantId: string, paymentId: string, providerRef: string): Promise<EventOutcome> {
  const status = await provider.fetchStatus(providerRef);
  if (status.status === 'pending') return 'pending';
  return withTenantTx(deps.db, sys(tenantId), async (tx, now) => {
    if (status.status === 'failed') {
      const r = await tx.updateTable('payments').set({ status: 'failed', failure_reason: 'failed at provider' }).where('tenant_id', '=', tenantId).where('id', '=', paymentId).where('status', '=', 'pending').executeTakeFirst();
      if (Number(r.numUpdatedRows) === 1) {
        await recordAudit(tx, { tenantId, actorType: 'system', action: 'billing.payment_failed', targetType: 'payment', targetId: paymentId });
        await deps.jobs?.enqueue(tx, 'billing.notify', { tenantId, kind: 'payment_failed', paymentId });
      }
      return 'failed';
    }
    return settlePayment(tx, deps, { tenantId, paymentId, observed: { amountMinor: status.amountMinor, currency: status.currency, paidAt: status.paidAt ?? now }, now, actor: { type: 'system' } });
  }) as Promise<EventOutcome>;
}

/**
 * Reconciliation cron (§15.6 step 5): gateway payments pending > 10 minutes are fetched (lost
 * webhooks); still pending after `gateway_pending_fail_hours` → failed and the owner is notified.
 */
export async function reconcilePayments(deps: BillingDeps, now: Date): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const provider = deps.provider;
  if (!provider) return counts;
  const { rows } = await sql<{ tenant_id: string; payment_id: string }>`select * from pending_gateway_payments(${new Date(now.getTime() - 10 * 60_000)})`.execute(deps.db);
  for (const r of rows) {
    const p = await withTenantTx(deps.db, sys(r.tenant_id), async (tx) => ({
      row: await tx.selectFrom('payments').select(['provider', 'provider_payment_ref', 'created_at']).where('tenant_id', '=', r.tenant_id).where('id', '=', r.payment_id).executeTakeFirstOrThrow(),
      failHours: (await billingSettings(tx)).gatewayPendingFailHours,
    }));
    if (p.row.provider !== provider.id || !p.row.provider_payment_ref) continue;
    let outcome: EventOutcome;
    try {
      outcome = await verifyAndSettle(deps, provider, r.tenant_id, r.payment_id, p.row.provider_payment_ref);
    } catch (err) {
      deps.logger?.warn({ err, paymentId: r.payment_id }, 'reconciliation: status fetch failed');
      continue;
    }
    if (outcome === 'pending' && addHours(p.row.created_at, p.failHours) <= now) {
      await withTenantTx(deps.db, sys(r.tenant_id), async (tx) => {
        const u = await tx.updateTable('payments').set({ status: 'failed', failure_reason: 'still pending at provider after the time limit' }).where('tenant_id', '=', r.tenant_id).where('id', '=', r.payment_id).where('status', '=', 'pending').executeTakeFirst();
        if (Number(u.numUpdatedRows) === 1) {
          await recordAudit(tx, { tenantId: r.tenant_id, actorType: 'system', action: 'billing.payment_failed', targetType: 'payment', targetId: r.payment_id, metadata: { reason: 'timeout' } });
          await deps.jobs?.enqueue(tx, 'billing.notify', { tenantId: r.tenant_id, kind: 'payment_failed', paymentId: r.payment_id });
        }
      });
      outcome = 'failed';
    }
    counts[outcome] = (counts[outcome] ?? 0) + 1;
  }
  return counts;
}

// ───────────────────────────── lifecycle (§14.4) ─────────────────────────────

export async function tenantsWithBillingDue(deps: Pick<BillingDeps, 'db'>, now: Date): Promise<string[]> {
  const s = await deps.db.transaction().execute((tx) => billingSettings(tx));
  const horizon = addDays(now, Math.max(s.trialNoticeDays, s.renewalNoticeDays) + 1);
  const statusBefore = addDays(now, -Math.min(s.suspendedToCancelledDays, s.cancelledReadonlyDays, s.pendingTimeoutDays));
  const { rows } = await sql<{ id: string }>`select t as id from tenants_with_billing_due(${horizon}, ${statusBefore}) t`.execute(deps.db);
  return rows.map((r) => r.id);
}

const liveSub = (tx: Tx, tenantId: string) =>
  tx.selectFrom('subscriptions').selectAll().where('tenant_id', '=', tenantId).where('status', 'in', ['trialing', 'active', 'past_due', 'suspended']).forUpdate().executeTakeFirst();

async function setSub(tx: Tx, sub: Sub, values: Partial<Record<keyof SubscriptionsTable, unknown>>) {
  await tx.updateTable('subscriptions').set(values as never).where('tenant_id', '=', sub.tenant_id).where('id', '=', sub.id).execute();
}

/** A lifecycle transition that the state machine refuses means inconsistent data: roll back loudly. */
async function mustTransition(tx: Tx, input: Parameters<typeof transitionTenant>[1]): Promise<void> {
  const r = await transitionTenant(tx, input);
  if (r.kind === 'rejected') throw new Error(`lifecycle: tenant ${input.tenantId} cannot move to ${input.to} (${r.code})`);
}

async function audit(tx: Tx, tenantId: string, action: string, targetId: string, metadata: Record<string, unknown> = {}) {
  await recordAudit(tx, { tenantId, actorType: 'system', action, targetType: 'subscription', targetId, metadata });
}

/**
 * All lifecycle steps for one tenant, each in its own transaction (a refused invoice — e.g. the tax
 * hard block — never blocks a status transition). Every step re-checks its condition under locks,
 * so running the job twice, or late, is harmless.
 */
export async function runLifecycle(deps: BillingDeps, tenantId: string): Promise<string[]> {
  const done: string[] = [];
  const step = async (name: string, fn: (tx: Tx, now: Date) => Promise<boolean>) => {
    const changed = await withTenantTx(deps.db, sys(tenantId), async (tx, now) => {
      await tx.selectFrom('tenants').select('id').where('id', '=', tenantId).forUpdate().executeTakeFirstOrThrow();
      return fn(tx, now);
    }, { statementTimeout: '60s' });
    if (changed) done.push(name);
  };

  // billing.trial_ending: first invoice (and owner email) `trial_notice_days` before the trial ends.
  await step('billing.trial_ending', async (tx, now) => {
    const sub = await liveSub(tx, tenantId);
    if (!sub || sub.status !== 'trialing' || !sub.trial_ends_at) return false;
    const s = await billingSettings(tx);
    if (addDays(sub.trial_ends_at, -s.trialNoticeDays) > now) return false;
    if ((await openInvoices(tx, tenantId, sub.id, 'first_period')).length) return false;
    const plan = await tx.selectFrom('plans').selectAll().where('id', '=', sub.plan_id).executeTakeFirstOrThrow();
    if (plan.code === TRIAL_PLAN_CODE) {
      // Nothing chosen yet, so nothing to invoice (ADR 0023): one "choose a plan" email.
      if (sub.trial_notified_at) return false;
      await tx.updateTable('subscriptions').set({ trial_notified_at: now }).where('tenant_id', '=', tenantId).where('id', '=', sub.id).execute();
      await deps.jobs?.enqueue(tx, 'billing.notify', { tenantId, kind: 'trial_ending' });
      return true;
    }
    const snap = planSnapshot(plan, sub.billing_interval);
    if (!snap) return false;
    const due = sub.trial_ends_at > now ? sub.trial_ends_at : addDays(now, s.checkoutDueDays);
    const issued = await issueFirstPeriodInvoice(tx, deps, tenantId, sub, snap, now, due);
    if (issued.kind === 'rejected') {
      deps.logger?.warn({ tenantId, code: issued.code }, 'trial invoice not issued');
      return false;
    }
    await deps.jobs?.enqueue(tx, 'billing.notify', { tenantId, kind: 'trial_ending', invoiceId: issued.body.id });
    return true;
  });

  // billing.trial_expired: trial over and unpaid → past_due with grace.
  await step('billing.trial_expired', async (tx, now) => {
    const sub = await liveSub(tx, tenantId);
    if (!sub || sub.status !== 'trialing' || !sub.trial_ends_at || sub.trial_ends_at > now) return false;
    const grace = addDays(now, (await billingSettings(tx)).graceDays);
    await setSub(tx, sub, { status: 'past_due', grace_ends_at: grace });
    await mustTransition(tx, { tenantId, to: 'past_due', graceEndsAt: grace, reason: 'trial ended unpaid', now, actor: { type: 'system' } });
    await audit(tx, tenantId, 'subscription.past_due', sub.id, { reason: 'trial_expired' });
    await deps.jobs?.enqueue(tx, 'billing.notify', { tenantId, kind: 'past_due' });
    return true;
  });

  // billing.renewal_invoices: `renewal_notice_days` before the period end; a pending plan change is
  // applied here after a fresh usage check (§15.9).
  await step('billing.renewal_invoices', async (tx, now) => {
    const sub = await liveSub(tx, tenantId);
    if (!sub || sub.status !== 'active' || sub.cancel_at_period_end) return false;
    const s = await billingSettings(tx);
    if (addDays(sub.current_period_end, -s.renewalNoticeDays) > now) return false;
    const existing = await tx
      .selectFrom('invoices')
      .select('id')
      .where('tenant_id', '=', tenantId)
      .where('subscription_id', '=', sub.id)
      .where('document_type', '=', 'invoice')
      .where('status', 'in', ['issued', 'paid', 'uncollectible'])
      .where('period_start', '=', sub.current_period_end)
      .executeTakeFirst();
    if (existing) return false;
    let planId = sub.plan_id;
    let interval = sub.billing_interval;
    if (sub.pending_plan_id && sub.pending_interval) {
      const refused = await checkDowngrade(tx, tenantId, await planEntitlements(tx, sub.pending_plan_id, sub.entitlement_overrides, sub.overrides_expire_at, now));
      if (refused) {
        await setSub(tx, sub, { pending_plan_id: null, pending_interval: null });
        await audit(tx, tenantId, 'subscription.plan_change_dropped', sub.id, { reason: refused.kind === 'rejected' ? refused.detail : null });
      } else {
        planId = sub.pending_plan_id;
        interval = sub.pending_interval;
      }
    }
    const plan = await tx.selectFrom('plans').selectAll().where('id', '=', planId).executeTakeFirstOrThrow();
    const snap = planSnapshot(plan, interval);
    if (!snap) return false;
    const start = sub.current_period_end;
    const end = addInterval(start, interval);
    const issued = await issueDocument(tx, deps, { tenantId, subscriptionId: sub.id, kind: 'renewal', currency: sub.currency, lines: [subscriptionLine(snap, start, end)], now, dueAt: start, periodStart: start, periodEnd: end, plan: snap });
    if (issued.kind === 'rejected') {
      deps.logger?.warn({ tenantId, code: issued.code }, 'renewal invoice not issued');
      return false;
    }
    await afterIssue(tx, deps, tenantId, issued.body.id);
    return true;
  });

  // billing.period_end: cancel at period end, or unpaid renewal → past_due. A paid renewal already moved the period.
  await step('billing.period_end', async (tx, now) => {
    const sub = await liveSub(tx, tenantId);
    if (!sub || sub.status !== 'active' || sub.current_period_end > now) return false;
    if (sub.cancel_at_period_end) {
      await setSub(tx, sub, { status: 'cancelled', cancelled_at: now });
      for (const inv of await openInvoices(tx, tenantId, sub.id)) await voidInvoice(tx, tenantId, inv.id, 'subscription cancelled', now);
      await mustTransition(tx, { tenantId, to: 'cancelled', reason: 'cancelled at period end', now, actor: { type: 'system' } });
      await audit(tx, tenantId, 'subscription.cancelled', sub.id, { reason: 'period_end' });
      return true;
    }
    const grace = addDays(now, (await billingSettings(tx)).graceDays);
    await setSub(tx, sub, { status: 'past_due', grace_ends_at: grace });
    for (const u of await openInvoices(tx, tenantId, sub.id, 'upgrade')) await voidInvoice(tx, tenantId, u.id, 'period ended', now);
    await mustTransition(tx, { tenantId, to: 'past_due', graceEndsAt: grace, reason: 'renewal unpaid at period end', now, actor: { type: 'system' } });
    await audit(tx, tenantId, 'subscription.past_due', sub.id, { reason: 'renewal_unpaid' });
    await deps.jobs?.enqueue(tx, 'billing.notify', { tenantId, kind: 'past_due' });
    return true;
  });

  // billing.grace_expired: past_due → suspended.
  await step('billing.grace_expired', async (tx, now) => {
    const sub = await liveSub(tx, tenantId);
    if (!sub || sub.status !== 'past_due' || !sub.grace_ends_at || sub.grace_ends_at > now) return false;
    await setSub(tx, sub, { status: 'suspended' });
    await mustTransition(tx, { tenantId, to: 'suspended', reason: 'grace period over', now, actor: { type: 'system' } });
    await audit(tx, tenantId, 'subscription.suspended', sub.id);
    return true;
  });

  // lifecycle.suspended_timeout: suspended for N days → cancelled; open invoices become uncollectible.
  await step('lifecycle.suspended_timeout', async (tx, now) => {
    const t = await tx.selectFrom('tenants').select(['status', 'status_changed_at']).where('id', '=', tenantId).executeTakeFirstOrThrow();
    const s = await billingSettings(tx);
    if (t.status !== 'suspended' || addDays(t.status_changed_at, s.suspendedToCancelledDays) > now) return false;
    const sub = await liveSub(tx, tenantId);
    if (sub) {
      await setSub(tx, sub, { status: 'cancelled', cancelled_at: now });
      await tx.updateTable('invoices').set({ status: 'uncollectible' }).where('tenant_id', '=', tenantId).where('subscription_id', '=', sub.id).where('status', '=', 'issued').execute();
      await audit(tx, tenantId, 'subscription.cancelled', sub.id, { reason: 'suspended_timeout' });
    }
    await mustTransition(tx, { tenantId, to: 'cancelled', reason: 'suspended too long', now, actor: { type: 'system' } });
    return true;
  });

  // lifecycle.cancelled_timeout: cancelled for N days → archived; customer credentials revoked; incomplete subs/open invoices closed.
  await step('lifecycle.cancelled_timeout', async (tx, now) => {
    const t = await tx.selectFrom('tenants').select(['status', 'status_changed_at']).where('id', '=', tenantId).executeTakeFirstOrThrow();
    const s = await billingSettings(tx);
    if (t.status !== 'cancelled' || addDays(t.status_changed_at, s.cancelledReadonlyDays) > now) return false;
    await mustTransition(tx, { tenantId, to: 'archived', reason: 'cancelled period over', now, actor: { type: 'system' } });
    await tx.updateTable('subscriptions').set({ status: 'expired' }).where('tenant_id', '=', tenantId).where('status', '=', 'incomplete').execute();
    await tx.updateTable('invoices').set({ status: 'void', voided_at: now, void_reason: 'tenant archived' }).where('tenant_id', '=', tenantId).where('status', 'in', ['issued', 'uncollectible']).execute();
    const revoked = await tx
      .updateTable('customer_credentials')
      .set({ status: 'revoked', revoked_at: now, revoked_reason: 'tenant_archived' })
      .where('tenant_id', '=', tenantId)
      .where('status', '=', 'active')
      .executeTakeFirst();
    await recordAudit(tx, { tenantId, actorType: 'system', action: 'customer.credentials_revoked', targetType: 'tenant', targetId: tenantId, metadata: { reason: 'tenant_archived', count: Number(revoked.numUpdatedRows) } });
    return true;
  });

  // lifecycle.pending_timeout: a business that never started → archived.
  await step('lifecycle.pending_timeout', async (tx, now) => {
    const t = await tx.selectFrom('tenants').select(['status', 'status_changed_at']).where('id', '=', tenantId).executeTakeFirstOrThrow();
    const s = await billingSettings(tx);
    if (t.status !== 'pending' || addDays(t.status_changed_at, s.pendingTimeoutDays) > now) return false;
    await mustTransition(tx, { tenantId, to: 'archived', reason: 'onboarding not completed', now, actor: { type: 'system' } });
    await tx.updateTable('subscriptions').set({ status: 'expired' }).where('tenant_id', '=', tenantId).where('status', '=', 'incomplete').execute();
    await tx.updateTable('invoices').set({ status: 'void', voided_at: now, void_reason: 'tenant archived' }).where('tenant_id', '=', tenantId).where('status', 'in', ['issued', 'uncollectible']).execute();
    return true;
  });
  return done;
}

// ───────────────────────────── PDFs and owner emails ─────────────────────────────

export async function renderInvoiceJob(deps: Pick<BillingDeps, 'db' | 'store'>, data: { tenantId: string; invoiceId: string }): Promise<void> {
  const r = await invoicePdf(deps, sys(data.tenantId), data.invoiceId);
  if (r.kind === 'rejected') throw new Error(`invoice ${data.invoiceId} not found`);
}

export type NotifyKind = 'invoice_issued' | 'payment_received' | 'payment_failed' | 'trial_ending' | 'past_due' | 'payment_report_rejected';

/** Emails the owners (and the billing email) of a business about billing (§16; provider DEC-13). */
export async function notifyOwners(deps: Pick<BillingDeps, 'db' | 'appUrl'>, email: EmailSender, data: { tenantId: string; kind: NotifyKind; invoiceId?: string; reason?: string }): Promise<number> {
  const target = await withTenantTx(deps.db, sys(data.tenantId), async (tx) => {
    const t = await tx.selectFrom('tenants').select(['slug', 'name', 'billing_email', 'locale']).where('id', '=', data.tenantId).executeTakeFirstOrThrow();
    const owners = await tx.selectFrom('v_member_profiles').select('email').where('tenant_id', '=', data.tenantId).where('role', '=', 'owner').where('status', '=', 'active').execute();
    const inv = data.invoiceId ? await tx.selectFrom('invoices').select(['number', 'total_minor', 'currency']).where('tenant_id', '=', data.tenantId).where('id', '=', data.invoiceId).executeTakeFirst() : undefined;
    return { t, recipients: [...new Set([...owners.map((o) => o.email), ...(t.billing_email ? [t.billing_email] : [])].map((e) => e.toLowerCase()))], inv };
  });
  const link = `${deps.appUrl.replace(/\/$/, '')}/t/${target.t.slug}/billing`;
  for (const to of target.recipients) {
    await email.send({
      to,
      template: `billing_${data.kind}`,
      locale: target.t.locale,
      link,
      params: { business: target.t.name, ...(data.reason ? { reason: data.reason } : {}), ...(target.inv?.number ? { invoiceNumber: target.inv.number, totalMinor: String(target.inv.total_minor), currency: target.inv.currency } : {}) },
    });
  }
  return target.recipients.length;
}
