import { sql, type Transaction } from 'kysely';
import type { Database } from '../../core/db/schema.js';

/** Owner-facing view of payment reports (ADR 0022). No service imports: used by the subscription view. */
type Tx = Transaction<Database>;
export const paidOn = sql<string>`to_char(r.paid_on, 'YYYY-MM-DD')`;

export interface ReportView {
  id: string;
  status: 'waiting' | 'confirmed' | 'rejected';
  amountMinor: number;
  paidOn: string;
  reference: string;
  reportedAt: Date;
  rejectReason: string | null;
}

/**
 * Latest report of each open invoice. A confirmed one only shows while its invoice is still open, which
 * means the recorded payment went to review (for example a different amount): the owner sees it is being checked.
 */
export async function latestReports(tx: Tx, tenantId: string, invoiceIds: string[]): Promise<Map<string, ReportView>> {
  if (!invoiceIds.length) return new Map();
  const rows = await tx
    .selectFrom('payment_reports as r')
    .select(['r.id', 'r.invoice_id', 'r.status', 'r.amount_minor', paidOn.as('paid_on'), 'r.reference', 'r.reported_at', 'r.reject_reason'])
    .where('r.tenant_id', '=', tenantId)
    .where('r.invoice_id', 'in', invoiceIds)
    .orderBy('r.reported_at', 'desc')
    .orderBy('r.id', 'desc')
    .execute();
  const out = new Map<string, ReportView>();
  for (const r of rows) {
    if (out.has(r.invoice_id)) continue;
    out.set(r.invoice_id, { id: r.id, status: r.status, amountMinor: Number(r.amount_minor), paidOn: r.paid_on, reference: r.reference, reportedAt: r.reported_at, rejectReason: r.reject_reason });
  }
  return out;
}

