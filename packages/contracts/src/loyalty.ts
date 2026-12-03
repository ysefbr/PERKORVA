import { z } from 'zod';
import { formatMillimes, MAX_MILLIMES, parseMillimes } from './money.js';

/**
 * Loyalty contracts (plan §11, §19.6). The program-rules schema encodes the SAME exclusive field
 * sets as the database (§9.7): each earning model and reward type owns its fields, and the others
 * must be absent. The API answers 400 from here before PostgreSQL ever sees the row.
 */
export const EARNING_MODELS = ['per_visit', 'per_service', 'per_amount'] as const;
export type EarningModel = (typeof EARNING_MODELS)[number];
export const REWARD_TYPES = ['free_service', 'discount_percent', 'discount_amount', 'custom'] as const;
export type RewardType = (typeof REWARD_TYPES)[number];
export const ADJUSTMENT_KINDS = ['goodwill', 'correction', 'migration'] as const;
export const REVIEW_FLAGS = ['above_review_threshold', 'amount_increased', 'capped', 'cooldown_overridden'] as const;
export type ReviewFlag = (typeof REVIEW_FLAGS)[number];

/** Money input (§11.16 #3): an integer of millimes, or a decimal string of TND ("145.500"). Never a float. */
export const MoneyInput = z.union([z.number(), z.string()]).transform((v, ctx) => {
  if (typeof v === 'string' && !/^\d{1,9}(\.\d{1,3})?$/.test(v)) {
    ctx.addIssue({ code: 'custom', message: 'decimal string with at most 3 decimals' });
    return z.NEVER;
  }
  const r = parseMillimes(v);
  if (!r.ok) {
    ctx.addIssue({ code: 'custom', message: `invalid amount (${r.reason})` });
    return z.NEVER;
  }
  return r.value;
});

const name = z.string().trim().min(1).max(80);
const description = z.string().trim().max(500).optional();

export const RewardInput = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('free_service'), serviceId: z.uuid(), name, description }),
  // 0.01–100 %, at most 2 decimals; stored as basis points.
  z.strictObject({ type: z.literal('discount_percent'), percent: z.number().min(0.01).max(100).multipleOf(0.01), name, description }),
  z.strictObject({ type: z.literal('discount_amount'), amountMinor: z.number().int().min(1).max(MAX_MILLIMES), name, description }),
  z.strictObject({ type: z.literal('custom'), name, description }),
]);
export type RewardInput = z.infer<typeof RewardInput>;

const eligibleService = z.strictObject({ serviceId: z.uuid(), points: z.number().int().min(1).max(1000).optional() });

const common = {
  requiredPoints: z.number().int().min(1).max(10_000),
  unitLabelSingular: z.string().trim().min(1).max(30),
  unitLabelPlural: z.string().trim().min(1).max(30),
  allServicesEligible: z.boolean(),
  eligibleServices: z.array(eligibleService).max(200),
  reward: RewardInput,
  rewardValidityDays: z.number().int().min(1).max(730).nullable(),
  minMinutesBetweenVisits: z.number().int().min(0).max(10_080),
  sourceTemplateId: z.uuid().optional(),
};

/** `ProgramRulesInput` (§19.6): a discriminated union on earningModel; foreign fields are rejected. */
export const ProgramRulesInput = z
  .discriminatedUnion('earningModel', [
    z.strictObject({ earningModel: z.literal('per_visit'), pointsPerVisit: z.number().int().min(1).max(1000), ...common }),
    z.strictObject({
      earningModel: z.literal('per_service'),
      maxPointsPerVisit: z.number().int().min(1).max(100_000).optional(),
      ...common,
      allServicesEligible: z.literal(false),
    }),
    z.strictObject({
      earningModel: z.literal('per_amount'),
      amountUnitMinor: z.number().int().min(1).max(MAX_MILLIMES),
      pointsPerAmountUnit: z.number().int().min(1).max(1000),
      maxPointsPerVisit: z.number().int().min(1).max(100_000),
      amountReviewThresholdMinor: z.number().int().min(1).max(MAX_MILLIMES).optional(),
      ...common,
    }),
  ])
  .superRefine((r, ctx) => {
    if ('maxPointsPerVisit' in r && r.maxPointsPerVisit !== undefined && r.maxPointsPerVisit > r.requiredPoints * 10) {
      ctx.addIssue({ code: 'custom', path: ['maxPointsPerVisit'], message: 'cap must be at most requiredPoints × 10' });
    }
    const ids = r.eligibleServices.map((s) => s.serviceId);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', path: ['eligibleServices'], message: 'duplicate service' });
    if (r.allServicesEligible && r.eligibleServices.length) {
      ctx.addIssue({ code: 'custom', path: ['eligibleServices'], message: 'must be empty when all services are eligible' });
    }
    r.eligibleServices.forEach((s, i) => {
      if ((r.earningModel === 'per_service') !== (s.points !== undefined)) {
        ctx.addIssue({ code: 'custom', path: ['eligibleServices', i, 'points'], message: r.earningModel === 'per_service' ? 'points required' : 'points only for per_service' });
      }
    });
  });
export type ProgramRulesInput = z.infer<typeof ProgramRulesInput>;

/** A reward definition or issued reward, as needed to describe it (§1.4, typed text). */
export interface RewardText {
  type: RewardType;
  name: string;
  discountBp?: number | null;
  amountMinor?: number | null;
}

const PERCENT_OFF: Record<string, (p: string) => string> = {
  fr: (p) => `${p} % de réduction`,
  ar: (p) => `خصم ${p}٪`,
  en: (p) => `${p}% off`,
};
const AMOUNT_OFF: Record<string, (a: string) => string> = {
  fr: (a) => `${a} de réduction`,
  ar: (a) => `خصم ${a}`,
  en: (a) => `${a} off`,
};

/**
 * `formatReward` (§11.6): one wording for the dashboard, the card and passes. Free-service and custom
 * rewards use their name; discounts state the value so the text cannot drift from the stored value.
 */
export function formatReward(r: RewardText, locale: string, currency = 'TND'): string {
  const lang = locale in PERCENT_OFF ? locale : 'fr';
  if (r.type === 'discount_percent' && r.discountBp) {
    const pct = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(r.discountBp / 100);
    return PERCENT_OFF[lang]!(pct);
  }
  if (r.type === 'discount_amount' && r.amountMinor) return AMOUNT_OFF[lang]!(formatMillimes(r.amountMinor, locale, currency));
  return r.name;
}

/** Basis points from a percent with at most 2 decimals (12.5 → 1250), without float drift. */
export const percentToBp = (percent: number): number => Math.round(percent * 100);
