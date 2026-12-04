import { z } from 'zod';
import { ADJUSTMENT_KINDS, LOCALES, MoneyInput, ProgramRulesInput, REVIEW_FLAGS } from '@lp/contracts';
import { queryDate } from '../../core/validation/fields.js';

/** Loyalty requests (plan §19.6). Money fields accept integer millimes or a decimal string (§11.16). */
export const LocaleQuery = z.object({ locale: z.enum(LOCALES).catch('fr') }).loose();

export const VisitBody = z.strictObject({
  customerId: z.uuid(),
  branchId: z.uuid(),
  lines: z.array(z.strictObject({ serviceId: z.uuid(), quantity: z.number().int().min(1).max(99).default(1) })).min(1).max(30),
  eligibleAmountMinor: MoneyInput.optional(),
  amountMinor: MoneyInput.optional(),
  amountOverrideReason: z.string().trim().min(5).max(300).optional(),
  performedByStaffMemberId: z.uuid().optional(),
  source: z.enum(['qr_scan', 'manual_search']),
  note: z.string().trim().max(300).optional(),
  cooldownOverride: z.strictObject({ reason: z.string().trim().min(3).max(500) }).optional(),
});
export type VisitBody = z.infer<typeof VisitBody>;

export const VoidBody = z.strictObject({ reason: z.string().trim().min(3).max(500), acknowledgeSettled: z.boolean().default(false) });
export const ReviewBody = z.strictObject({ note: z.string().trim().max(300).optional() });
export const PartialRefundBody = z.strictObject({
  refundAmountMinor: MoneyInput.refine((v) => v > 0, 'must be greater than 0'),
  reason: z.string().trim().min(10).max(500),
});
export const RedeemBody = z.strictObject({ branchId: z.uuid(), redeemedValueMinor: MoneyInput.optional(), note: z.string().trim().max(300).optional() });
export const CancelBody = z.strictObject({ reason: z.string().trim().min(3).max(500) });
export const AdjustmentBody = z
  .strictObject({
    points: z.number().int().min(-10_000).max(10_000).refine((n) => n !== 0, 'must not be 0'),
    kind: z.enum(ADJUSTMENT_KINDS),
    reason: z.string().trim().min(10).max(500),
    relatedVisitId: z.uuid().optional(),
  })
  .refine((b) => b.kind === 'correction' || b.points > 0, { path: ['points'], message: 'goodwill and migration add points' });

export const PreviewBody = z.strictObject({
  rules: ProgramRulesInput,
  sample: z.strictObject({ serviceIds: z.array(z.uuid()).max(30).optional(), eligibleAmountMinor: MoneyInput.optional() }).default({}),
});

export const VisitsQuery = z.strictObject({
  locale: z.enum(LOCALES).optional(),
  from: queryDate.optional(),
  to: queryDate.optional(),
  branchId: z.uuid().optional(),
  memberId: z.uuid().optional(),
  staffMemberId: z.uuid().optional(),
  customerId: z.uuid().optional(),
  status: z.enum(['confirmed', 'voided']).optional(),
  voidEffect: z.enum(['no_points', 'reversed', 'recalculated', 'written_off_settled']).optional(),
  reviewStatus: z.enum(['not_required', 'pending', 'accepted', 'voided']).optional(),
  reviewFlag: z.enum(REVIEW_FLAGS).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const RewardsQuery = z.strictObject({
  locale: z.enum(LOCALES).default('fr'),
  status: z.enum(['available', 'redeemed', 'expired', 'cancelled']).optional(),
  expiringWithinDays: z.coerce.number().int().min(1).max(365).optional(),
  customerId: z.uuid().optional(),
  rewardType: z.enum(['free_service', 'discount_percent', 'discount_amount', 'custom']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const IdParam = z.strictObject({ slug: z.string(), id: z.uuid() });
