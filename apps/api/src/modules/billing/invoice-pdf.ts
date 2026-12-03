import type { Selectable } from 'kysely';
import { formatMillimes } from '@lp/contracts';
import type { InvoiceLinesTable, InvoicesTable } from '../../core/db/schema.js';
import { A4, PdfDocument } from './pdf.js';
import { snapshotOf } from './documents.js';

/**
 * Invoice and credit-note PDF (plan §15.4) in French, the language of Tunisian commercial documents
 * (mandatory mentions come from the tax rules, EXT-05). Everything printed comes from the stored
 * invoice, its lines and its billing_snapshot, so a re-render is identical.
 */
const DATE = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Tunis', day: '2-digit', month: '2-digit', year: 'numeric' });
const d = (v: Date | null) => (v ? DATE.format(v) : '—');

interface Party {
  name?: string | null;
  legalName?: string | null;
  taxIdentifier?: string | null;
  address?: unknown;
  billingEmail?: string | null;
  email?: string | null;
}

const addressText = (a: unknown): string | null => {
  if (!a) return null;
  if (typeof a === 'string') return a;
  if (typeof a === 'object') return Object.values(a as Record<string, unknown>).filter((v) => typeof v === 'string' && v).join(', ') || null;
  return null;
};

export function renderInvoicePdf(
  invoice: Selectable<InvoicesTable>,
  lines: Selectable<InvoiceLinesTable>[],
  extra: { correctsNumber?: string | null } = {},
): { pdf: Buffer; unsupportedCharacters: boolean } {
  const snap = snapshotOf(invoice.billing_snapshot);
  const seller = (snap.seller ?? {}) as Party;
  const buyer = (snap.buyer ?? {}) as Party;
  const credit = invoice.document_type === 'credit_note';
  const money = (m: string | number) => formatMillimes(Number(m), 'fr', invoice.currency);
  const doc = new PdfDocument();
  const left = 50;
  const right = A4.width - 50;
  let y = A4.height - 60;

  if (snap.specimen) {
    doc.text(left, y + 25, 'SPÉCIMEN — document sans valeur fiscale (règles fiscales ou identité du vendeur non confirmées)', { size: 9, font: 'bold', gray: 0.35 });
  }
  doc.text(left, y, credit ? 'AVOIR' : 'FACTURE', { size: 20, font: 'bold' });
  doc.text(right, y, `N° ${invoice.number ?? 'BROUILLON'}`, { size: 12, font: 'bold', align: 'right' });
  y -= 18;
  doc.text(right, y, `Date d'émission : ${d(invoice.issued_at)}`, { size: 9, align: 'right' });
  if (!credit && invoice.due_at) doc.text(right, y - 12, `Échéance : ${d(invoice.due_at)}`, { size: 9, align: 'right' });
  if (credit && extra.correctsNumber) doc.text(right, y - 12, `Rectifie la facture ${extra.correctsNumber}`, { size: 9, align: 'right' });

  // Parties
  y -= 40;
  const party = (x: number, title: string, p: Party) => {
    let yy = y;
    doc.text(x, yy, title, { size: 8, font: 'bold', gray: 0.4 });
    yy -= 14;
    for (const line of [p.legalName ?? p.name, p.legalName && p.name && p.name !== p.legalName ? p.name : null, addressText(p.address), p.taxIdentifier ? `Matricule fiscal : ${p.taxIdentifier}` : null, p.billingEmail ?? p.email]) {
      if (!line) continue;
      doc.text(x, yy, line, { size: 9 });
      yy -= 12;
    }
    return yy;
  };
  const yA = party(left, 'VENDEUR', seller);
  const yB = party(320, 'CLIENT', buyer);
  y = Math.min(yA, yB) - 20;

  // Lines
  const cols = { desc: left, qty: 330, unit: 410, tax: 450, total: right };
  doc.text(cols.desc, y, 'Désignation', { size: 8, font: 'bold' });
  doc.text(cols.qty, y, 'Qté', { size: 8, font: 'bold', align: 'right' });
  doc.text(cols.unit, y, 'PU HT', { size: 8, font: 'bold', align: 'right' });
  doc.text(cols.tax, y, 'TVA', { size: 8, font: 'bold', align: 'right' });
  doc.text(cols.total, y, 'Total TTC', { size: 8, font: 'bold', align: 'right' });
  y -= 6;
  doc.line(left, y, right, y);
  y -= 14;
  for (const l of lines) {
    const yStart = y;
    const yAfter = doc.paragraph(cols.desc, y, l.description, 240, { size: 9 });
    doc.text(cols.qty, yStart, String(l.quantity), { size: 9, font: 'mono', align: 'right' });
    doc.text(cols.unit, yStart, money(l.unit_price_minor).replace(` ${invoice.currency}`, ''), { size: 9, font: 'mono', align: 'right' });
    doc.text(cols.tax, yStart, `${(l.tax_rate_bp / 100).toString().replace('.', ',')} %`, { size: 9, font: 'mono', align: 'right' });
    doc.text(cols.total, yStart, money(l.line_total_minor).replace(` ${invoice.currency}`, ''), { size: 9, font: 'mono', align: 'right' });
    y = yAfter - 4;
    if (y < 160) {
      doc.addPage();
      y = A4.height - 60;
    }
  }
  doc.line(left, y + 6, right, y + 6);

  // Totals
  y -= 10;
  const total = (label: string, value: string | number, bold = false) => {
    doc.text(400, y, label, { size: 9, font: bold ? 'bold' : 'regular', align: 'right' });
    doc.text(right, y, money(value), { size: 9, font: 'mono', align: 'right' });
    y -= 14;
  };
  total('Total HT', invoice.subtotal_minor);
  total('TVA', invoice.tax_minor);
  if (Number(invoice.stamp_duty_minor) > 0 || !credit) total('Timbre fiscal', invoice.stamp_duty_minor);
  total(credit ? 'Total de l’avoir TTC' : 'Total TTC', invoice.total_minor, true);
  if (!credit) {
    total('Déjà payé', invoice.amount_paid_minor);
    if (Number(invoice.amount_credited_minor) > 0) total('Avoirs', invoice.amount_credited_minor);
    total('Reste à payer', Math.max(0, Number(invoice.total_minor) - Number(invoice.amount_paid_minor)), true);
  }

  // Period, plan and mentions
  y -= 10;
  if (invoice.period_start && invoice.period_end) {
    doc.text(left, y, `Période : du ${d(invoice.period_start)} au ${d(invoice.period_end)}`, { size: 9 });
    y -= 12;
  }
  if (invoice.status === 'void') {
    doc.text(left, y, `ANNULÉE le ${d(invoice.voided_at)} : ${invoice.void_reason ?? ''}`, { size: 9, font: 'bold' });
    y -= 12;
  }
  const rule = (snap.taxRule ?? {}) as { mentions?: string[] };
  for (const m of rule.mentions ?? []) y = doc.paragraph(left, y, m, right - left, { size: 8 });
  doc.text(left, 40, `${credit ? 'Avoir' : 'Facture'} ${invoice.number ?? ''} — montants en ${invoice.currency}`, { size: 7, gray: 0.4 });

  const pdf = doc.toBuffer({ title: `${credit ? 'Avoir' : 'Facture'} ${invoice.number ?? ''}` });
  return { pdf, unsupportedCharacters: doc.unsupported };
}
