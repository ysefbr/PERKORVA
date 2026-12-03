import { describe, expect, it } from 'vitest';
import { lineTax } from '@lp/contracts';
import { issuanceBlockers, splitGross } from '../../src/modules/billing/documents.js';
import { renderInvoicePdf } from '../../src/modules/billing/invoice-pdf.js';
import { encodeWinAnsi, PdfDocument } from '../../src/modules/billing/pdf.js';
import { addInterval, tunisDate, tunisYear } from '../../src/modules/billing/settings.js';

describe('calendar helpers', () => {
  it('adds months with month-end clamping and years across leap days', () => {
    expect(addInterval(new Date('2027-01-31T10:00:00Z'), 'month').toISOString()).toBe('2027-02-28T10:00:00.000Z');
    expect(addInterval(new Date('2028-01-31T10:00:00Z'), 'month').toISOString()).toBe('2028-02-29T10:00:00.000Z');
    expect(addInterval(new Date('2027-03-15T10:00:00Z'), 'month').toISOString()).toBe('2027-04-15T10:00:00.000Z');
    expect(addInterval(new Date('2028-02-29T10:00:00Z'), 'year').toISOString()).toBe('2029-02-28T10:00:00.000Z');
  });
  it('uses the Africa/Tunis calendar for the invoice series year', () => {
    // 23:30 UTC on 31 December is already 1 January in Tunis (UTC+1).
    expect(tunisDate(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    expect(tunisYear(new Date('2026-12-31T23:30:00Z'))).toBe(2027);
    expect(tunisYear(new Date('2026-12-31T22:30:00Z'))).toBe(2026);
  });
});

describe('credit note tax split', () => {
  it('splits a tax-included amount exactly (net + tax = gross)', () => {
    for (const gross of [1, 5, 119, 10_000, 71_210, 999_999]) {
      const { net, tax } = splitGross(gross, 1900);
      expect(net + tax).toBe(gross);
      expect(Math.abs(tax - lineTax(1, net, 1900))).toBeLessThanOrEqual(1);
    }
    expect(splitGross(11_900, 1900)).toEqual({ net: 10_000, tax: 1_900 });
  });
  it('lists what blocks real invoices', () => {
    const rule = { effectiveFrom: '2026-01-01', vatRateBp: 1900, stampDutyMinor: 1000, rounding: 'half_up' as const, confirmed: false, confirmedBy: null, confirmedAt: null, mentions: [] };
    expect(issuanceBlockers(rule, { legalName: null, taxIdentifier: null, address: null, email: null })).toEqual(['tax_rules_unconfirmed', 'seller_legal_name', 'seller_tax_identifier']);
    expect(issuanceBlockers({ ...rule, confirmed: true }, { legalName: 'SARL X', taxIdentifier: '1234567A/M/A/000', address: null, email: null })).toEqual([]);
    expect(issuanceBlockers(null, { legalName: 'SARL X', taxIdentifier: '1', address: null, email: null })).toEqual(['tax_rule']);
  });
});

describe('PDF writer', () => {
  it('produces a structurally valid PDF with exact xref offsets', () => {
    const doc = new PdfDocument();
    doc.text(50, 800, 'Facture n° INV-2027-000001 (été) — 59,000 TND');
    doc.line(50, 790, 545, 790);
    doc.addPage();
    doc.text(50, 800, 'Page 2');
    const buf = doc.toBuffer({ title: 'Test' });
    const s = buf.toString('latin1');
    expect(s.startsWith('%PDF-1.4\n')).toBe(true);
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
    const xrefAt = Number(/startxref\n(\d+)\n/.exec(s)![1]);
    expect(s.slice(xrefAt, xrefAt + 4)).toBe('xref');
    const entries = [...s.slice(xrefAt).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    entries.forEach((offset, i) => expect(s.slice(offset).startsWith(`${i + 1} 0 obj`)).toBe(true));
    expect(s).toContain('/Count 2');
    expect(s).toContain('\\351t\\351'); // "été" in WinAnsi octal escapes
    expect(doc.unsupported).toBe(false);
  });

  it('escapes PDF string delimiters and flags characters outside WinAnsi', () => {
    expect(encodeWinAnsi('a(b)\\').bytes).toEqual([0x61, 0x28, 0x62, 0x29, 0x5c]);
    expect(encodeWinAnsi('مرحبا').unsupported).toBe(true);
    expect(encodeWinAnsi('1 000,000 €').bytes).toEqual([0x31, 0x20, 0x30, 0x30, 0x30, 0x2c, 0x30, 0x30, 0x30, 0x20, 0x80]);
    const doc = new PdfDocument();
    doc.text(10, 10, 'x (y) \\ z');
    expect(doc.toBuffer({ title: 't' }).toString('latin1')).toContain('(x \\(y\\) \\\\ z) Tj');
  });

  it('renders an invoice from its stored rows, with the specimen notice when rules are unconfirmed', () => {
    const now = new Date('2027-03-01T10:00:00Z');
    const invoice = {
      id: 'i1', tenant_id: 't1', subscription_id: 's1', document_type: 'invoice' as const, corrects_invoice_id: null, number: 'INV-2027-000042', status: 'issued' as const,
      currency: 'TND', subtotal_minor: '59000', tax_minor: '11210', stamp_duty_minor: '1000', total_minor: '71210', amount_paid_minor: '0', amount_credited_minor: '0',
      period_start: null, period_end: null, issued_at: now, due_at: now, paid_at: null, voided_at: null, void_reason: null, pdf_object_key: null, created_at: now, updated_at: now,
      billing_snapshot: { kind: 'first_period', specimen: true, seller: { legalName: null }, buyer: { name: 'Salon Test', legalName: 'Salon Test SARL', taxIdentifier: '1234567/A' }, plan: null, taxRule: { mentions: ['Mention légale.'] } },
    };
    const lines = [{ id: 'l1', tenant_id: 't1', invoice_id: 'i1', line_no: 1, kind: 'subscription' as const, description: 'Abonnement Pro (mensuel)', quantity: 1, unit_price_minor: '59000', tax_rate_bp: 1900, tax_minor: '11210', line_total_minor: '70210', period_start: null, period_end: null, created_at: now }];
    const { pdf, unsupportedCharacters } = renderInvoicePdf(invoice, lines);
    const s = pdf.toString('latin1');
    expect(s).toContain('INV-2027-000042');
    expect(s).toContain('SP\\311CIMEN');
    expect(s).toContain('(71,210 TND) Tj');
    expect(unsupportedCharacters).toBe(false);
  });
});
