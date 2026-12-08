import { z } from 'zod';
import { MANUAL_METHODS } from '@lp/contracts';

const interval = z.enum(['month', 'year']);
const reason = z.string().trim().min(5).max(500);
const millimes = z.number().int().positive().max(999_999_999_999);

export const CheckoutBody = z
  .strictObject({
    invoiceId: z.uuid().optional(),
    planCode: z.string().regex(/^[a-z0-9_]{2,40}$/).optional(),
    interval: interval.optional(),
    method: z.enum(['gateway', 'manual_transfer']),
  })
  .refine((b) => (b.invoiceId ? !b.planCode && !b.interval : !!b.planCode && !!b.interval), { message: 'either invoiceId, or planCode and interval', path: ['invoiceId'] });

export const ChangePlanBody = z.strictObject({ planCode: z.string().regex(/^[a-z0-9_]{2,40}$/), interval });
export const CancelBody = z.strictObject({ reason: z.string().trim().min(1).max(500).optional() });
export const ListQuery = z.object({ cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(100).default(25) });
export const IdParam = z.object({ id: z.uuid() });

// ── platform ──
export const SubscriptionsQuery = ListQuery.extend({ q: z.string().trim().max(100).optional(), status: z.enum(['incomplete', 'trialing', 'active', 'past_due', 'suspended', 'cancelled', 'expired']).optional() });
export const PatchSubscriptionBody = z.strictObject({
  trialEndsAt: z.iso.datetime({ offset: true }).optional(),
  planCode: z.string().regex(/^[a-z0-9_]{2,40}$/).optional(),
  entitlementOverrides: z.record(z.string(), z.unknown()).optional(),
  overridesExpireAt: z.iso.datetime({ offset: true }).nullable().optional(),
  reason,
});
const price = z.number().int().min(0).max(999_999_999_999).nullable();
export const CreatePlanBody = z.strictObject({
  code: z.string().regex(/^[a-z0-9_]{2,40}$/),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).nullable().optional(),
  priceMonthlyMinor: price.optional(),
  priceAnnualMinor: price.optional(),
  trialDays: z.number().int().min(0).max(90).optional(),
  isPublic: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
  entitlements: z.record(z.string(), z.unknown()),
});
export const UpdatePlanBody = z.strictObject({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  status: z.enum(['active', 'retired']).optional(),
  priceMonthlyMinor: price.optional(),
  priceAnnualMinor: price.optional(),
  trialDays: z.number().int().min(0).max(90).optional(),
  isPublic: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
  reason: z.string().trim().max(500).optional(),
});
export const EntitlementsBody = z.strictObject({ entitlements: z.record(z.string(), z.unknown()), reason: z.string().trim().max(500).optional() });
export const InvoicesQuery = ListQuery.extend({
  status: z.enum(['issued', 'paid', 'void', 'uncollectible']).optional(),
  documentType: z.enum(['invoice', 'credit_note']).optional(),
  tenantId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
});
export const VoidBody = z.strictObject({ reason });
export const CreditNoteBody = z.strictObject({ invoiceId: z.uuid(), amountMinor: millimes, reason });
export const PaymentsQuery = ListQuery.extend({ status: z.enum(['pending', 'succeeded', 'failed', 'needs_review', 'refunded', 'partially_refunded']).optional(), tenantId: z.uuid().optional() });
export const ManualPaymentBody = z.strictObject({
  invoiceId: z.uuid(),
  amountMinor: millimes,
  method: z.enum(MANUAL_METHODS),
  reference: z.string().trim().min(3).max(100),
  receivedAt: z.iso.datetime({ offset: true }),
});
// ADR 0022: owner payment reports and their review.
const tunisDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), 'invalid date');
export const PaymentReportBody = z.strictObject({ amountMinor: millimes, paidOn: tunisDay, reference: z.string().trim().min(3).max(60) });
export const ReportsQuery = ListQuery.extend({ status: z.enum(['waiting', 'confirmed', 'rejected']).optional() });
export const ConfirmReportBody = z.strictObject({ amountMinor: millimes, receivedAt: z.iso.datetime({ offset: true }), reference: z.string().trim().min(3).max(100) });
export const RejectReportBody = z.strictObject({ reason });
export const RefundBody = z.strictObject({ amountMinor: millimes, reason, method: z.enum(['provider', 'manual_transfer', 'manual_cash']) });
export const EventsQuery = ListQuery.extend({ verification: z.enum(['pending', 'verified', 'rejected', 'unmatched']).optional() });
