import type { Kysely, Transaction } from 'kysely';
import type { Logger } from 'pino';
import { recordAudit } from '../../core/audit/audit.js';
import type { Database } from '../../core/db/schema.js';
import type { JobQueue } from '../../core/jobs/boss.js';
import type { ObjectStore } from '../../core/storage/object-store.js';
import { transitionTenant } from '../tenants/tenant-status.js';
import { openInvoices, snapshotOf, voidInvoice } from './documents.js';
import type { PaymentProvider } from './provider.js';
import { addInterval } from './settings.js';

type Tx = Transaction<Database>;

export interface BillingDeps {
  db: Kysely<Database>;
  /** false in production (EXT-05 / DEC-03 hard block, ADR 0012). */
  allowUnconfirmedTax: boolean;
  /** null until DEC-12/EXT-04: checkout by gateway answers 503 GATEWAY_UNAVAILABLE. */
  provider: PaymentProvider | null;
  store: ObjectStore;
  /** Transactional enqueue for PDFs and owner emails; PDFs are also rendered on demand. */
  jobs?: JobQueue;
  /** Staff app base URL (return page and email links). */
  appUrl: string;
  /** Public API base URL (gateway webhooks). */
  apiUrl: string;
  logger?: Logger;
}

export interface Actor {
  type: 'system' | 'platform';
  userId?: string | null;
}

export type SettleResult = 'activated' | 'already_settled' | 'needs_review' | 'not_found';

const LIVE_TO_ACTIVE = ['trial', 'past_due', 'suspended', 'cancelled', 'pending'] as const;

/**
 * Activation transaction (plan §15.6 step 4), shared by the webhook job, the reconciliation cron and
 * manual payments. Locks: L1 tenant FOR UPDATE → subscription → invoice → payment (L7 order).
 * Idempotent: an already settled payment is a no-op. An amount or currency that differs from the
 * invoice's open balance sets `needs_review` and changes nothing else.
 */
export async function settlePayment(
  tx: Tx,
  deps: Pick<BillingDeps, 'jobs' | 'logger'>,
  input: { tenantId: string; paymentId: string; observed: { amountMinor: number; currency: string; paidAt: Date }; now: Date; actor: Actor },
): Promise<SettleResult> {
  const { tenantId, paymentId, now } = input;
  const ref = await tx.selectFrom('payments').select(['invoice_id']).where('tenant_id', '=', tenantId).where('id', '=', paymentId).executeTakeFirst();
  if (!ref) return 'not_found';
  const inv0 = await tx.selectFrom('invoices').select('subscription_id').where('tenant_id', '=', tenantId).where('id', '=', ref.invoice_id).executeTakeFirstOrThrow();

  const tenant = await tx.selectFrom('tenants').select(['status', 'slug']).where('id', '=', tenantId).forUpdate().executeTakeFirstOrThrow();
  const sub = await tx.selectFrom('subscriptions').selectAll().where('tenant_id', '=', tenantId).where('id', '=', inv0.subscription_id).forUpdate().executeTakeFirstOrThrow();
  const invoice = await tx.selectFrom('invoices').selectAll().where('tenant_id', '=', tenantId).where('id', '=', ref.invoice_id).forUpdate().executeTakeFirstOrThrow();
  const payment = await tx.selectFrom('payments').selectAll().where('tenant_id', '=', tenantId).where('id', '=', paymentId).forUpdate().executeTakeFirstOrThrow();

  if (['succeeded', 'refunded', 'partially_refunded'].includes(payment.status)) return 'already_settled';
  if (payment.status === 'needs_review') return 'needs_review';

  const snap = snapshotOf(invoice.billing_snapshot);
  const open = Number(invoice.total_minor) - Number(invoice.amount_paid_minor);
  const mismatch: string[] = [];
  if (!['issued', 'uncollectible'].includes(invoice.status)) mismatch.push(`invoice_${invoice.status}`);
  if (tenant.status === 'archived') mismatch.push('tenant_archived');
  if (sub.status === 'cancelled' || sub.status === 'expired') mismatch.push(`subscription_${sub.status}`);
  if (
    snap.kind === 'upgrade' &&
    (sub.status !== 'active' || (invoice.period_end && invoice.period_end.getTime() !== sub.current_period_end.getTime()))
  ) {
    mismatch.push('upgrade_stale_or_inactive');
  }
  if (input.observed.currency !== invoice.currency || payment.currency !== invoice.currency) mismatch.push('currency');
  if (input.observed.amountMinor !== Number(payment.amount_minor) || input.observed.amountMinor !== open) mismatch.push('amount');
  if (mismatch.length) {
    await tx
      .updateTable('payments')
      .set({ status: 'needs_review', failure_reason: `mismatch: ${mismatch.join(', ')}` })
      .where('id', '=', paymentId)
      .where('tenant_id', '=', tenantId)
      .execute();
    await recordAudit(tx, {
      tenantId,
      actorType: input.actor.type,
      actorUserId: input.actor.userId ?? null,
      action: 'billing.payment_needs_review',
      targetType: 'payment',
      targetId: paymentId,
      metadata: { mismatch, observedMinor: input.observed.amountMinor, openMinor: open, invoiceNumber: invoice.number },
    });
    deps.logger?.error({ tenantId, paymentId, mismatch }, 'ALERT billing: payment needs review');
    return 'needs_review';
  }

  await tx
    .updateTable('payments')
    .set({ status: 'succeeded', succeeded_at: input.observed.paidAt, failure_reason: null })
    .where('id', '=', paymentId)
    .where('tenant_id', '=', tenantId)
    .execute();
  await tx
    .updateTable('invoices')
    .set({ amount_paid_minor: Number(invoice.amount_paid_minor) + input.observed.amountMinor, status: 'paid', paid_at: input.observed.paidAt })
    .where('id', '=', invoice.id)
    .where('tenant_id', '=', tenantId)
    .execute();

  // Subscription effect by document kind (§15.9).
  const plan = snap.plan;
  const planFields = plan ? { plan_id: plan.id, billing_interval: plan.interval, price_minor: plan.priceMinor } : {};
  const clearsPending = plan && sub.pending_plan_id === plan.id && sub.pending_interval === plan.interval ? { pending_plan_id: null, pending_interval: null } : {};
  if (snap.kind === 'first_period') {
    // Period starts at payment (trial conversion, first payment, reactivation).
    const interval = plan?.interval ?? sub.billing_interval;
    await tx
      .updateTable('subscriptions')
      .set({ ...planFields, status: 'active', current_period_start: now, current_period_end: addInterval(now, interval), grace_ends_at: null, cancel_at_period_end: false, pending_plan_id: null, pending_interval: null })
      .where('id', '=', sub.id)
      .where('tenant_id', '=', tenantId)
      .execute();
  } else if (snap.kind === 'renewal') {
    await tx
      .updateTable('subscriptions')
      .set({ ...planFields, ...clearsPending, status: 'active', current_period_start: invoice.period_start!, current_period_end: invoice.period_end!, grace_ends_at: null })
      .where('id', '=', sub.id)
      .where('tenant_id', '=', tenantId)
      .execute();
    for (const u of await openInvoices(tx, tenantId, sub.id, 'upgrade')) await voidInvoice(tx, tenantId, u.id, 'renewal settled', now);
  } else if (snap.kind === 'upgrade') {
    await tx.updateTable('subscriptions').set({ ...planFields, pending_plan_id: null, pending_interval: null }).where('id', '=', sub.id).where('tenant_id', '=', tenantId).execute();
    // A renewal already issued at the old price is voided; the renewal job reissues it at the new price.
    for (const r of await openInvoices(tx, tenantId, sub.id, 'renewal')) await voidInvoice(tx, tenantId, r.id, 'plan upgraded', now);
  }

  if ((LIVE_TO_ACTIVE as readonly string[]).includes(tenant.status)) {
    const t = await transitionTenant(tx, { tenantId, to: 'active', reason: 'payment verified', now, actor: { type: input.actor.type, userId: input.actor.userId ?? null } });
    if (t.kind === 'rejected') throw new Error(`settlePayment: tenant transition refused (${t.code})`);
    // First purchase without a trial: setup continues at the loyalty step, as after starting a trial.
    if (tenant.status === 'pending') {
      await tx.updateTable('tenants').set({ onboarding_step: 'loyalty' }).where('id', '=', tenantId).where('onboarding_step', '<>', 'done').execute();
    }
  }

  await recordAudit(tx, {
    tenantId,
    actorType: input.actor.type,
    actorUserId: input.actor.userId ?? null,
    action: 'billing.payment_succeeded',
    targetType: 'payment',
    targetId: paymentId,
    metadata: { invoiceNumber: invoice.number, amountMinor: input.observed.amountMinor, method: payment.method, kind: snap.kind },
  });
  await deps.jobs?.enqueue(tx, 'billing.notify', { tenantId, kind: 'payment_received', invoiceId: invoice.id });
  return 'activated';
}
