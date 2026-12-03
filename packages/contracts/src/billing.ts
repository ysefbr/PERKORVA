import { z } from 'zod';
import { EARNING_MODELS } from './loyalty.js';
import { ENTITLEMENT_KEYS, type EntitlementKey } from './permissions.js';

/** Billing contracts (plan §15). Amounts are integer minor units (millimes for TND). */

const limit = z.union([z.number().int().min(0).max(10_000_000), z.null()]);

/** Value schema per registry key (§15.8). Unknown keys are rejected (strict object). */
export const ENTITLEMENT_VALUE_SCHEMAS = {
  customers_limit: limit,
  seats_limit: limit,
  branches_limit: limit,
  services_limit: limit,
  custom_branding: z.boolean(),
  earning_models: z
    .array(z.enum(EARNING_MODELS))
    .min(1)
    .refine((a) => new Set(a).size === a.length, 'duplicate earning model'),
  apple_wallet: z.boolean(),
  google_wallet: z.boolean(),
  analytics_advanced: z.boolean(),
  notifications: z.boolean(),
  export: z.boolean(),
} satisfies Record<EntitlementKey, z.ZodType>;

/** A partial entitlement map (plan overrides, plan edits): every key known, every value typed. */
export const EntitlementMap = z.strictObject(
  Object.fromEntries(ENTITLEMENT_KEYS.map((k) => [k, ENTITLEMENT_VALUE_SCHEMAS[k].optional()])) as {
    [K in EntitlementKey]: z.ZodOptional<(typeof ENTITLEMENT_VALUE_SCHEMAS)[K]>;
  },
);
export type EntitlementMap = z.infer<typeof EntitlementMap>;

/** A complete entitlement map (a plan must define every key). */
export const FullEntitlementMap = z.strictObject(ENTITLEMENT_VALUE_SCHEMAS);

/**
 * Tax rules (`platform_settings.billing.tax_rules`, §15.1): effective-dated, and unconfirmed until a
 * Tunisian accountant confirms them [EXT-05]. Unconfirmed rules block real invoices (ADR 0012).
 */
export const TaxRule = z.strictObject({
  effectiveFrom: z.iso.date(),
  vatRateBp: z.number().int().min(0).max(10_000),
  stampDutyMinor: z.number().int().min(0).max(100_000),
  rounding: z.literal('half_up'),
  confirmed: z.boolean(),
  confirmedBy: z.string().max(200).nullable(),
  confirmedAt: z.iso.date().nullable(),
  /** Mandatory mentions printed on every invoice (e.g. legal notices), in French. */
  mentions: z.array(z.string().min(1).max(300)).max(10),
});
export type TaxRule = z.infer<typeof TaxRule>;
export const TaxRules = z.array(TaxRule).min(1);

/** The rule in effect on a date (YYYY-MM-DD in Africa/Tunis): the latest `effectiveFrom` ≤ date. */
export function taxRuleOn(rules: readonly TaxRule[], date: string): TaxRule | null {
  let best: TaxRule | null = null;
  for (const r of rules) if (r.effectiveFrom <= date && (!best || r.effectiveFrom > best.effectiveFrom)) best = r;
  return best;
}

export const INVOICE_STATUSES = ['draft', 'issued', 'paid', 'void', 'uncollectible'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export const PAYMENT_STATUSES = ['pending', 'succeeded', 'failed', 'needs_review', 'refunded', 'partially_refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const MANUAL_METHODS = ['manual_transfer', 'manual_cash', 'manual_cheque'] as const;
export type ManualMethod = (typeof MANUAL_METHODS)[number];
export const BILLING_INTERVALS = ['month', 'year'] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];
