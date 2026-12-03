import { sql, type Transaction } from 'kysely';
import { divRoundHalfUp, lineTax, ok, rejected, taxRuleOn, type Outcome, type TaxRule } from '@lp/contracts';
import type { Database, InvoiceLineKind } from '../../core/db/schema.js';
import { uuidv7 } from '../../core/ids.js';
import { billingSettings, tunisDate, tunisYear, type Seller } from './settings.js';

/**
 * Invoices and credit notes (plan §15.2–§15.4). A document is built as a draft and issued in the same
 * transaction: the number comes from a locked counter row (§15.3), taken as the LAST lock (L7), so a
 * rolled-back transaction never leaves a gap. Numbered documents are never deleted.
 */
type Tx = Transaction<Database>;

export type DocumentKind = 'first_period' | 'renewal' | 'upgrade' | 'credit_note';

export interface PlanSnapshot {
  id: string;
  code: string;
  name: string;
  interval: 'month' | 'year';
  priceMinor: number;
}

export interface LineInput {
  kind: InvoiceLineKind;
  description: string;
  quantity?: number;
  unitPriceMinor: number;
  /** Credit-note lines: the gross (tax-included) amount is fixed and the tax is derived from it. */
  grossMinor?: number;
  periodStart?: Date | null;
  periodEnd?: Date | null;
}

export interface IssueInput {
  tenantId: string;
  subscriptionId: string;
  kind: DocumentKind;
  currency: string;
  lines: LineInput[];
  now: Date;
  dueAt: Date | null;
  periodStart?: Date | null;
  periodEnd?: Date | null;
  plan?: PlanSnapshot;
  correctsInvoiceId?: string;
  /** Credit notes: stamp duty credited back (only on a full credit, ADR 0012). */
  stampDutyMinor?: number;
  extra?: Record<string, unknown>;
}

export interface IssueOptions {
  /** false in production: unconfirmed tax rules or a missing seller identity block issuance (EXT-05, DEC-03). */
  allowUnconfirmedTax: boolean;
}

export interface IssuedDocument {
  id: string;
  number: string;
  totalMinor: number;
  specimen: boolean;
}

/** Why real invoices cannot be issued yet; empty when they can. */
export function issuanceBlockers(rule: TaxRule | null, seller: Seller): string[] {
  const missing: string[] = [];
  if (!rule) missing.push('tax_rule');
  else if (!rule.confirmed) missing.push('tax_rules_unconfirmed');
  if (!seller.legalName) missing.push('seller_legal_name');
  if (!seller.taxIdentifier) missing.push('seller_tax_identifier');
  return missing;
}

/** Pre-check before any state change that leads to issuing a document (commit-then-reject safety). */
export async function issuanceRejection(tx: Tx, opts: IssueOptions, now: Date): Promise<Outcome<never> | null> {
  const settings = await billingSettings(tx);
  const rule = taxRuleOn(settings.taxRules, tunisDate(now));
  const blockers = issuanceBlockers(rule, settings.seller);
  return !rule || (blockers.length && !opts.allowUnconfirmedTax) ? rejected(409, 'TAX_RULES_UNCONFIRMED', { missing: blockers }) : null;
}

/** Splits a tax-included amount: net = round_half_up(gross × 10000 / (10000 + rate)), tax = gross − net. */
export function splitGross(grossMinor: number, taxRateBp: number): { net: number; tax: number } {
  const net = divRoundHalfUp(BigInt(grossMinor) * 10_000n, BigInt(10_000 + taxRateBp));
  return { net, tax: grossMinor - net };
}

export async function issueDocument(tx: Tx, opts: IssueOptions, input: IssueInput): Promise<Outcome<IssuedDocument>> {
  const settings = await billingSettings(tx);
  const rule = taxRuleOn(settings.taxRules, tunisDate(input.now));
  const blockers = issuanceBlockers(rule, settings.seller);
  if (!rule || (blockers.length && !opts.allowUnconfirmedTax)) return rejected(409, 'TAX_RULES_UNCONFIRMED', { missing: blockers });
  const specimen = blockers.length > 0;

  const buyer = await tx
    .selectFrom('tenants')
    .select(['name', 'legal_name', 'tax_identifier', 'address', 'billing_email'])
    .where('id', '=', input.tenantId)
    .executeTakeFirstOrThrow();

  const isCredit = input.kind === 'credit_note';
  const lines = input.lines.map((l, i) => {
    const quantity = l.quantity ?? 1;
    if (l.grossMinor !== undefined) {
      const { net, tax } = splitGross(l.grossMinor, rule.vatRateBp);
      return { ...l, lineNo: i + 1, quantity: 1, unitPriceMinor: net, tax, total: l.grossMinor };
    }
    const tax = lineTax(quantity, l.unitPriceMinor, rule.vatRateBp);
    return { ...l, lineNo: i + 1, quantity, tax, total: quantity * l.unitPriceMinor + tax };
  });
  const subtotal = lines.reduce((s, l) => s + l.quantity * l.unitPriceMinor, 0);
  const tax = lines.reduce((s, l) => s + l.tax, 0);
  const stamp = isCredit ? (input.stampDutyMinor ?? 0) : rule.stampDutyMinor;
  if (subtotal < 0 || tax < 0) throw new Error('issueDocument: negative document totals');

  const id = uuidv7();
  await tx
    .insertInto('invoices')
    .values({
      id,
      tenant_id: input.tenantId,
      subscription_id: input.subscriptionId,
      document_type: isCredit ? 'credit_note' : 'invoice',
      corrects_invoice_id: input.correctsInvoiceId ?? null,
      currency: input.currency,
      subtotal_minor: subtotal,
      tax_minor: tax,
      stamp_duty_minor: stamp,
      total_minor: subtotal + tax + stamp,
      period_start: input.periodStart ?? null,
      period_end: input.periodEnd ?? null,
      billing_snapshot: JSON.stringify({
        kind: input.kind,
        specimen,
        seller: settings.seller,
        buyer: {
          name: buyer.name,
          legalName: buyer.legal_name,
          taxIdentifier: buyer.tax_identifier,
          address: buyer.address,
          billingEmail: buyer.billing_email,
        },
        plan: input.plan ?? null,
        taxRule: rule,
        ...input.extra,
      }),
    })
    .execute();
  await tx
    .insertInto('invoice_lines')
    .values(
      lines.map((l) => ({
        id: uuidv7(),
        tenant_id: input.tenantId,
        invoice_id: id,
        line_no: l.lineNo,
        kind: l.kind,
        description: l.description,
        quantity: l.quantity,
        unit_price_minor: l.unitPriceMinor,
        tax_rate_bp: rule.vatRateBp,
        tax_minor: l.tax,
        line_total_minor: l.total,
        period_start: l.periodStart ?? null,
        period_end: l.periodEnd ?? null,
      })),
    )
    .execute();

  // §15.3: the counter row is the last lock of the transaction (L7), held until COMMIT.
  const year = tunisYear(input.now);
  const series = `${isCredit ? 'CN' : 'INV'}-${year}`;
  await tx
    .insertInto('invoice_number_series')
    .values({ series_key: series, document_type: isCredit ? 'credit_note' : 'invoice', year, prefix: `${series}-` })
    .onConflict((oc) => oc.column('series_key').doNothing())
    .execute();
  const counter = await tx
    .updateTable('invoice_number_series')
    .set({ next_number: sql`next_number + 1` })
    .where('series_key', '=', series)
    .returning(['prefix', sql<string>`next_number - 1`.as('assigned')])
    .executeTakeFirstOrThrow();
  const number = `${counter.prefix}${String(counter.assigned).padStart(6, '0')}`;
  const issued = await tx
    .updateTable('invoices')
    .set({ number, status: 'issued', issued_at: input.now, due_at: input.dueAt })
    .where('tenant_id', '=', input.tenantId)
    .where('id', '=', id)
    .where('status', '=', 'draft')
    .executeTakeFirst();
  if (Number(issued.numUpdatedRows) !== 1) throw new Error('issueDocument: draft not issued exactly once');
  return ok({ id, number, totalMinor: subtotal + tax + stamp, specimen }, 201);
}

/** Voids an unpaid issued invoice; it keeps its number (§15.3). Pending gateway payments fail. */
export async function voidInvoice(tx: Tx, tenantId: string, invoiceId: string, reason: string, now: Date): Promise<boolean> {
  const r = await tx
    .updateTable('invoices')
    .set({ status: 'void', voided_at: now, void_reason: reason })
    .where('tenant_id', '=', tenantId)
    .where('id', '=', invoiceId)
    .where('status', 'in', ['issued', 'uncollectible'])
    .where('amount_paid_minor', '=', '0')
    .executeTakeFirst();
  if (Number(r.numUpdatedRows) !== 1) return false;
  await tx
    .updateTable('payments')
    .set({ status: 'failed', failure_reason: 'invoice voided' })
    .where('tenant_id', '=', tenantId)
    .where('invoice_id', '=', invoiceId)
    .where('status', '=', 'pending')
    .execute();
  return true;
}

/** Open (issued, unpaid) invoices of a subscription, optionally of one snapshot kind. */
export async function openInvoices(tx: Tx, tenantId: string, subscriptionId: string, kind?: DocumentKind) {
  let q = tx
    .selectFrom('invoices')
    .selectAll()
    .where('tenant_id', '=', tenantId)
    .where('subscription_id', '=', subscriptionId)
    .where('document_type', '=', 'invoice')
    .where('status', 'in', ['issued', 'uncollectible']);
  if (kind) q = q.where(sql<boolean>`billing_snapshot->>'kind' = ${kind}`);
  return q.orderBy('issued_at').orderBy('id').execute();
}

export const snapshotOf = (v: unknown) => v as { kind: DocumentKind; specimen: boolean; plan: PlanSnapshot | null; [k: string]: unknown };
