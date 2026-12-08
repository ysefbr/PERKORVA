import { describe, expect, it } from 'vitest';
import { invoiceReportState, readReportForm, tunisToday } from '../src/features/billing/report.js';

const waiting = { id: 'r1', status: 'waiting' as const, amountMinor: 71210, paidOn: '2026-12-07', reference: 'VIR-1', reportedAt: '2026-12-07T10:00:00Z', rejectReason: null };
const rejectedReport = { ...waiting, status: 'rejected' as const, rejectReason: 'No transfer found' };

describe('invoiceReportState', () => {
  it('offers pay and "I have paid" when nothing was reported', () => {
    expect(invoiceReportState(null)).toEqual({ canPay: true, canReport: true, notice: null });
  });
  it('hides both while a report waits for the billing team', () => {
    expect(invoiceReportState(waiting)).toEqual({ canPay: false, canReport: false, notice: 'waiting' });
  });
  it('hides both and says the transfer is being checked when the confirmed payment did not settle the invoice', () => {
    expect(invoiceReportState({ ...waiting, status: 'confirmed' })).toEqual({ canPay: false, canReport: false, notice: 'checking' });
  });
  it('shows the rejection and lets the owner report again', () => {
    expect(invoiceReportState(rejectedReport)).toEqual({ canPay: true, canReport: true, notice: 'rejected' });
  });
});

describe('readReportForm', () => {
  const today = '2026-12-08';
  it('accepts a valid report and converts the amount to millimes', () => {
    expect(readReportForm({ reference: ' VIR-123 ', paidOn: '2026-12-08', amount: '71.210' }, today)).toEqual({ ok: true, body: { reference: 'VIR-123', paidOn: '2026-12-08', amountMinor: 71210 } });
  });
  it('flags a short reference, a future date and an invalid amount', () => {
    expect(readReportForm({ reference: 'ab', paidOn: '2026-12-09', amount: '12,5' }, today)).toEqual({ ok: false, errors: { reference: 'short', paidOn: 'future', amount: 'invalid' } });
  });
  it('flags a missing date and a zero amount', () => {
    expect(readReportForm({ reference: 'VIR-1', paidOn: '', amount: '0' }, today)).toEqual({ ok: false, errors: { paidOn: 'missing', amount: 'invalid' } });
  });
});

describe('tunisToday', () => {
  it('uses the Africa/Tunis calendar (UTC+1)', () => {
    expect(tunisToday(new Date('2026-12-08T23:30:00Z'))).toBe('2026-12-09');
    expect(tunisToday(new Date('2026-12-08T22:30:00Z'))).toBe('2026-12-08');
  });
});
