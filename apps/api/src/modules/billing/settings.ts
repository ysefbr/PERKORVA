import type { Transaction } from 'kysely';
import { z } from 'zod';
import { TaxRules, type TaxRule } from '@lp/contracts';
import type { Database } from '../../core/db/schema.js';

/** Billing configuration from `platform_settings` (plan §15, A-13). Values are data, validated on read. */
type Tx = Transaction<Database>;

export const Seller = z.object({
  legalName: z.string().min(1).max(200).nullable(),
  taxIdentifier: z.string().min(1).max(40).nullable(),
  address: z.string().min(1).max(300).nullable(),
  email: z.string().max(200).nullable(),
});
export type Seller = z.infer<typeof Seller>;

export const BankDetails = z.object({
  bankName: z.string().max(120).nullable(),
  accountHolder: z.string().max(200).nullable(),
  rib: z.string().max(40).nullable(),
  iban: z.string().max(40).nullable(),
});
export type BankDetails = z.infer<typeof BankDetails>;

const days = z.number().int().min(0).max(3650);

/** The plan every new business starts on (ADR 0023). Never sold: not public, so checkout and change-plan refuse it. */
export const TRIAL_PLAN_CODE = 'trial';

export interface BillingSettings {
  taxRules: TaxRule[];
  seller: Seller;
  bank: BankDetails;
  graceDays: number;
  trialNoticeDays: number;
  renewalNoticeDays: number;
  checkoutDueDays: number;
  gatewayPendingFailHours: number;
  suspendedToCancelledDays: number;
  cancelledReadonlyDays: number;
  pendingTimeoutDays: number;
  /** Online payment shown and accepted (ADR 0022); off until a gateway is chosen (DEC-12). */
  gatewayEnabled: boolean;
}

const KEYS = {
  taxRules: ['billing.tax_rules', TaxRules],
  seller: ['billing.seller', Seller],
  bank: ['billing.bank_details', BankDetails],
  graceDays: ['billing.grace_days', days],
  trialNoticeDays: ['billing.trial_notice_days', days],
  renewalNoticeDays: ['billing.renewal_notice_days', days],
  checkoutDueDays: ['billing.checkout_due_days', days],
  gatewayPendingFailHours: ['billing.gateway_pending_fail_hours', days],
  suspendedToCancelledDays: ['lifecycle.suspended_to_cancelled_days', days],
  cancelledReadonlyDays: ['lifecycle.cancelled_readonly_days', days],
  pendingTimeoutDays: ['lifecycle.pending_timeout_days', days],
  gatewayEnabled: ['billing.gateway_enabled', z.boolean()],
} as const satisfies Record<keyof BillingSettings, readonly [string, z.ZodType]>;

/** Reads every billing setting; a missing or malformed value is a configuration error (fail loudly). */
export async function billingSettings(tx: Tx): Promise<BillingSettings> {
  const rows = await tx
    .selectFrom('platform_settings')
    .select(['key', 'value'])
    .where('key', 'in', Object.values(KEYS).map(([k]) => k))
    .execute();
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const out: Record<string, unknown> = {};
  for (const [name, [key, schema]] of Object.entries(KEYS)) {
    const parsed = (schema as z.ZodType).safeParse(byKey.get(key));
    if (!parsed.success) throw new Error(`platform setting ${key} is missing or invalid`);
    out[name] = parsed.data;
  }
  return out as unknown as BillingSettings;
}

// ── Calendar helpers. Africa/Tunis is UTC+1 without daylight saving. ──

const TUNIS = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis', year: 'numeric', month: '2-digit', day: '2-digit' });

/** YYYY-MM-DD of an instant in Africa/Tunis (tax rule dates, invoice series year). */
export const tunisDate = (d: Date): string => TUNIS.format(d);
export const tunisYear = (d: Date): number => Number(tunisDate(d).slice(0, 4));

export const addDays = (d: Date, n: number): Date => new Date(d.getTime() + n * 86_400_000);
export const addHours = (d: Date, n: number): Date => new Date(d.getTime() + n * 3_600_000);

/** Adds one billing interval; a month-end start is clamped (31 Jan + 1 month = 28/29 Feb). */
export function addInterval(d: Date, interval: 'month' | 'year'): Date {
  const months = interval === 'month' ? 1 : 12;
  const r = new Date(d.getTime());
  const day = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + months);
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, last));
  return r;
}
