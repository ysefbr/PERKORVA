import { parseMillimes } from '@lp/contracts/money';
import type { PaymentReport } from '../../lib/types.js';

/** Owner side of payment reports (ADR 0022): what an open invoice offers, and the "I've paid" form. */
export interface ReportState {
  canPay: boolean;
  canReport: boolean;
  notice: 'waiting' | 'checking' | 'rejected' | null;
}

export function invoiceReportState(report: PaymentReport | null): ReportState {
  if (report?.status === 'waiting') return { canPay: false, canReport: false, notice: 'waiting' };
  // Confirmed but the invoice is still open: the payment is with the billing team for review.
  if (report?.status === 'confirmed') return { canPay: false, canReport: false, notice: 'checking' };
  return { canPay: true, canReport: true, notice: report?.status === 'rejected' ? 'rejected' : null };
}

/** YYYY-MM-DD in the Africa/Tunis calendar (the server checks the transfer date against it). */
export const tunisToday = (now = new Date()): string => now.toLocaleDateString('en-CA', { timeZone: 'Africa/Tunis' });

export interface ReportForm {
  reference: string;
  paidOn: string;
  amount: string;
}
export type ReportFormErrors = Partial<{ reference: 'short'; paidOn: 'missing' | 'future'; amount: 'invalid' }>;

export function readReportForm(f: ReportForm, today: string): { ok: true; body: { reference: string; paidOn: string; amountMinor: number } } | { ok: false; errors: ReportFormErrors } {
  const errors: ReportFormErrors = {};
  const reference = f.reference.trim();
  if (reference.length < 3) errors.reference = 'short';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.paidOn)) errors.paidOn = 'missing';
  else if (f.paidOn > today) errors.paidOn = 'future';
  const amount = parseMillimes(f.amount.trim());
  if (!amount.ok || amount.value <= 0) errors.amount = 'invalid';
  if (Object.keys(errors).length || !amount.ok) return { ok: false, errors };
  return { ok: true, body: { reference, paidOn: f.paidOn, amountMinor: amount.value } };
}
