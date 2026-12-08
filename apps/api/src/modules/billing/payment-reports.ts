import type { Transaction } from 'kysely';
import { ok, rejected, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import { uniqueViolation } from '../../core/db/pg-errors.js';
import type { Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { uuidv7 } from '../../core/ids.js';
import type { TenantContext } from '../../core/tenancy/index.js';
import type { BillingDeps, SettleResult } from './activation.js';
import { recordManualPaymentTx } from './platform.service.js';
import { paidOn } from './report-views.js';
import { tunisDate } from './settings.js';

/**
 * Payment reports (ADR 0022): an owner says "I've paid" by bank transfer; a billing admin confirms the
 * report (which records the payment through the manual-payment path) or rejects it with a reason.
 * A report is never a payment and never changes the account by itself.
 */
type Tx = Transaction<Database>;
export { latestReports, type ReportView } from './report-views.js';


// ───────────────────────────── owner ─────────────────────────────

/** POST /t/{slug}/billing/invoices/{id}/payment-reports */
export async function createPaymentReport(
  deps: Pick<BillingDeps, 'db'>,
  t: TenantContext,
  userId: string,
  invoiceId: string,
  body: { amountMinor: number; paidOn: string; reference: string },
): Promise<Outcome<{ id: string; status: 'waiting' }>> {
  try {
    return await withTenantTx(deps.db, { tenantId: t.tenantId, userId, actorType: 'user' }, async (tx, now) => {
      const inv = await tx.selectFrom('invoices').select(['id', 'status', 'document_type', 'currency']).where('tenant_id', '=', t.tenantId).where('id', '=', invoiceId).executeTakeFirst();
      if (!inv || inv.document_type !== 'invoice') return rejected(404, 'INVOICE_NOT_FOUND');
      if (!['issued', 'uncollectible'].includes(inv.status)) return rejected(409, 'INVOICE_NOT_OPEN', { status: inv.status });
      if (body.paidOn > tunisDate(now)) return rejected(400, 'VALIDATION_FAILED', { field: 'paidOn', reason: 'future' });
      const id = uuidv7();
      const reference = body.reference.trim();
      await tx
        .insertInto('payment_reports')
        .values({ id, tenant_id: t.tenantId, invoice_id: inv.id, amount_minor: body.amountMinor, currency: inv.currency, paid_on: body.paidOn, reference, reported_by_user_id: userId })
        .execute();
      await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'billing.payment_reported', targetType: 'invoice', targetId: inv.id, metadata: { reportId: id, amountMinor: body.amountMinor, paidOn: body.paidOn, reference } });
      return ok({ id, status: 'waiting' as const }, 201);
    });
  } catch (err) {
    if (uniqueViolation(err) === 'payment_reports_one_waiting') return rejected(409, 'PAYMENT_REPORT_EXISTS');
    throw err;
  }
}

// ───────────────────────────── platform ─────────────────────────────

const pctx = (tenantId: string, userId: string) => ({ tenantId, userId, actorType: 'platform' as const });
const cursorOf = (at: Date, id: string) => Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');
function parseCursor(c: string | undefined): { at: Date; id: string } | null {
  if (!c) return null;
  const [at, id] = Buffer.from(c, 'base64url').toString().split('|');
  const d = new Date(at ?? '');
  return Number.isNaN(d.getTime()) || !id ? null : { at: d, id };
}

/** GET /platform/payment-reports (A-07 "To confirm"): newest first. */
export async function listPaymentReports(deps: Pick<BillingDeps, 'db'>, q: { status?: 'waiting' | 'confirmed' | 'rejected' | undefined; limit: number; cursor?: string | undefined }) {
  let query = deps.db
    .selectFrom('payment_reports as r')
    .innerJoin('tenants as t', 't.id', 'r.tenant_id')
    .innerJoin('invoices as i', 'i.id', 'r.invoice_id')
    .innerJoin('users as u', 'u.id', 'r.reported_by_user_id')
    .select([
      'r.id',
      'r.status',
      'r.amount_minor',
      'r.currency',
      paidOn.as('paid_on'),
      'r.reference',
      'r.reported_at',
      'r.reject_reason',
      'u.email as reported_by',
      't.id as tenant_id',
      't.name as tenant_name',
      't.slug',
      'i.id as invoice_id',
      'i.number as invoice_number',
      'i.status as invoice_status',
      'i.total_minor',
      'i.amount_paid_minor',
    ]);
  if (q.status) query = query.where('r.status', '=', q.status);
  const c = parseCursor(q.cursor);
  if (c) query = query.where((eb) => eb.or([eb('r.reported_at', '<', c.at), eb.and([eb('r.reported_at', '=', c.at), eb('r.id', '<', c.id)])]));
  const rows = await query.orderBy('r.reported_at', 'desc').orderBy('r.id', 'desc').limit(q.limit + 1).execute();
  const page = rows.slice(0, q.limit);
  const last = page[page.length - 1];
  return ok({
    items: page.map((r) => ({
      id: r.id,
      status: r.status,
      amountMinor: Number(r.amount_minor),
      currency: r.currency,
      paidOn: r.paid_on,
      reference: r.reference,
      reportedAt: r.reported_at,
      reportedBy: r.reported_by,
      rejectReason: r.reject_reason,
      tenant: { id: r.tenant_id, name: r.tenant_name, slug: r.slug },
      invoice: { id: r.invoice_id, number: r.invoice_number, status: r.invoice_status, amountDueMinor: Number(r.total_minor) - Number(r.amount_paid_minor) },
    })),
    nextCursor: rows.length > q.limit && last ? cursorOf(last.reported_at, last.id) : null,
  });
}

/** GET /platform/payment-reports/summary: the count behind the Payments badge. */
export async function paymentReportsSummary(deps: Pick<BillingDeps, 'db'>) {
  const row = await deps.db.selectFrom('payment_reports').select((eb) => eb.fn.countAll<string>().as('n')).where('status', '=', 'waiting').executeTakeFirstOrThrow();
  return ok({ waiting: Number(row.n) });
}

/** Locks L1 then the report; refuses a report that is no longer waiting. */
async function lockWaiting(tx: Tx, tenantId: string, id: string) {
  await tx.selectFrom('tenants').select('id').where('id', '=', tenantId).forUpdate().executeTakeFirstOrThrow();
  const report = await tx.selectFrom('payment_reports').selectAll().where('tenant_id', '=', tenantId).where('id', '=', id).forUpdate().executeTakeFirstOrThrow();
  return report.status === 'waiting' ? report : null;
}

async function headOf(deps: Pick<BillingDeps, 'db'>, id: string) {
  return deps.db.selectFrom('payment_reports').select(['tenant_id', 'status']).where('id', '=', id).executeTakeFirst();
}

/** POST /platform/payment-reports/{id}/confirm: records the payment (manual transfer) and closes the report. */
export async function confirmPaymentReport(
  deps: Pick<BillingDeps, 'db' | 'jobs' | 'logger'>,
  userId: string,
  id: string,
  body: { amountMinor: number; receivedAt: string; reference: string },
): Promise<Outcome<{ paymentId: string; result: SettleResult }>> {
  const head = await headOf(deps, id);
  if (!head) return rejected(404, 'PAYMENT_REPORT_NOT_FOUND');
  try {
    return await withTenantTx(deps.db, pctx(head.tenant_id, userId), async (tx, now) => {
      const report = await lockWaiting(tx, head.tenant_id, id);
      if (!report) return rejected(409, 'PAYMENT_REPORT_NOT_WAITING');
      const recorded = await recordManualPaymentTx(tx, deps, {
        userId,
        tenantId: head.tenant_id,
        currency: report.currency,
        body: { invoiceId: report.invoice_id, amountMinor: body.amountMinor, method: 'manual_transfer', reference: body.reference, receivedAt: body.receivedAt },
        now,
      });
      if (recorded.kind === 'rejected') return recorded;
      await tx
        .updateTable('payment_reports')
        .set({ status: 'confirmed', payment_id: recorded.body.paymentId, reviewed_by_user_id: userId, reviewed_at: now })
        .where('tenant_id', '=', head.tenant_id)
        .where('id', '=', id)
        .execute();
      await recordAudit(tx, {
        tenantId: head.tenant_id,
        actorType: 'platform',
        actorUserId: userId,
        action: 'billing.payment_report_confirmed',
        targetType: 'payment',
        targetId: recorded.body.paymentId,
        metadata: { reportId: id, reportedMinor: Number(report.amount_minor), confirmedMinor: body.amountMinor, result: recorded.body.result },
      });
      return ok(recorded.body, 200);
    });
  } catch (err) {
    if (uniqueViolation(err) === 'payments_manual_ref') return rejected(409, 'PAYMENT_REFERENCE_EXISTS');
    throw err;
  }
}

/** POST /platform/payment-reports/{id}/reject: the owner is told why and can report again. */
export async function rejectPaymentReport(deps: Pick<BillingDeps, 'db' | 'jobs'>, userId: string, id: string, body: { reason: string }): Promise<Outcome<{ id: string; status: 'rejected' }>> {
  const head = await headOf(deps, id);
  if (!head) return rejected(404, 'PAYMENT_REPORT_NOT_FOUND');
  return withTenantTx(deps.db, pctx(head.tenant_id, userId), async (tx, now) => {
    const report = await lockWaiting(tx, head.tenant_id, id);
    if (!report) return rejected(409, 'PAYMENT_REPORT_NOT_WAITING');
    const reason = body.reason.trim();
    await tx.updateTable('payment_reports').set({ status: 'rejected', reject_reason: reason, reviewed_by_user_id: userId, reviewed_at: now }).where('tenant_id', '=', head.tenant_id).where('id', '=', id).execute();
    await recordAudit(tx, { tenantId: head.tenant_id, actorType: 'platform', actorUserId: userId, action: 'billing.payment_report_rejected', targetType: 'invoice', targetId: report.invoice_id, reason, metadata: { reportId: id, reference: report.reference } });
    await deps.jobs?.enqueue(tx, 'billing.notify', { tenantId: head.tenant_id, kind: 'payment_report_rejected', invoiceId: report.invoice_id, reason });
    return ok({ id, status: 'rejected' as const });
  });
}
