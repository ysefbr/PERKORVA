import { describe, expect, it } from 'vitest';
import { formatReward, MoneyInput, percentToBp, ProgramRulesInput } from '../src/loyalty.js';

const S1 = '0195f0a0-0000-7000-8000-000000000001';
const S2 = '0195f0a0-0000-7000-8000-000000000002';
const base = {
  requiredPoints: 10,
  unitLabelSingular: 'visit',
  unitLabelPlural: 'visits',
  allServicesEligible: true,
  eligibleServices: [],
  reward: { type: 'custom', name: 'Gift' },
  rewardValidityDays: 90,
  minMinutesBetweenVisits: 120,
} as const;

const parse = (v: unknown) => ProgramRulesInput.safeParse(v);

describe('ProgramRulesInput: exclusive field sets (§9.7 mirrored in Zod)', () => {
  it('accepts one valid configuration per model', () => {
    expect(parse({ ...base, earningModel: 'per_visit', pointsPerVisit: 1 }).success).toBe(true);
    expect(
      parse({ ...base, earningModel: 'per_service', allServicesEligible: false, eligibleServices: [{ serviceId: S1, points: 2 }], maxPointsPerVisit: 20 }).success,
    ).toBe(true);
    expect(
      parse({ ...base, earningModel: 'per_amount', amountUnitMinor: 1000, pointsPerAmountUnit: 1, maxPointsPerVisit: 100, amountReviewThresholdMinor: 500000 }).success,
    ).toBe(true);
  });
  it('rejects fields that belong to another model', () => {
    expect(parse({ ...base, earningModel: 'per_visit', pointsPerVisit: 1, amountUnitMinor: 1000 }).success).toBe(false);
    expect(parse({ ...base, earningModel: 'per_visit', pointsPerVisit: 1, maxPointsPerVisit: 5 }).success).toBe(false);
    expect(parse({ ...base, earningModel: 'per_amount', amountUnitMinor: 1000, pointsPerAmountUnit: 1, maxPointsPerVisit: 10, pointsPerVisit: 1 }).success).toBe(false);
  });
  it('requires each model’s own fields', () => {
    expect(parse({ ...base, earningModel: 'per_visit' }).success).toBe(false);
    expect(parse({ ...base, earningModel: 'per_amount', amountUnitMinor: 1000, pointsPerAmountUnit: 1 }).success).toBe(false);
  });
  it('per_service: never all services; points on every row, and only there', () => {
    expect(parse({ ...base, earningModel: 'per_service', allServicesEligible: true }).success).toBe(false);
    expect(parse({ ...base, earningModel: 'per_service', allServicesEligible: false, eligibleServices: [{ serviceId: S1 }] }).success).toBe(false);
    expect(parse({ ...base, earningModel: 'per_visit', pointsPerVisit: 1, allServicesEligible: false, eligibleServices: [{ serviceId: S1, points: 2 }] }).success).toBe(false);
  });
  it('cap bound, duplicates and rows with all services eligible', () => {
    expect(parse({ ...base, earningModel: 'per_amount', amountUnitMinor: 1000, pointsPerAmountUnit: 1, maxPointsPerVisit: 101 }).success).toBe(false);
    expect(parse({ ...base, earningModel: 'per_visit', pointsPerVisit: 1, allServicesEligible: false, eligibleServices: [{ serviceId: S1 }, { serviceId: S1 }] }).success).toBe(false);
    expect(parse({ ...base, earningModel: 'per_visit', pointsPerVisit: 1, eligibleServices: [{ serviceId: S2 }] }).success).toBe(false);
  });
  it('reward fields follow the reward type', () => {
    expect(parse({ ...base, earningModel: 'per_visit', pointsPerVisit: 1, reward: { type: 'free_service', serviceId: S1, name: 'Free cut' } }).success).toBe(true);
    expect(parse({ ...base, earningModel: 'per_visit', pointsPerVisit: 1, reward: { type: 'free_service', name: 'Free cut' } }).success).toBe(false);
    expect(parse({ ...base, earningModel: 'per_visit', pointsPerVisit: 1, reward: { type: 'custom', name: 'X', percent: 10 } }).success).toBe(false);
    expect(parse({ ...base, earningModel: 'per_visit', pointsPerVisit: 1, reward: { type: 'discount_percent', percent: 12.5, name: 'X' } }).success).toBe(true);
    expect(parse({ ...base, earningModel: 'per_visit', pointsPerVisit: 1, reward: { type: 'discount_percent', percent: 12.345, name: 'X' } }).success).toBe(false);
  });
});

describe('MoneyInput (§11.16 #3)', () => {
  it.each([
    ['145.5', 145500],
    ['145.500', 145500],
    ['0', 0],
    [145500, 145500],
  ])('%s → %s millimes', (input, out) => {
    expect(MoneyInput.parse(input)).toBe(out);
  });
  it.each([['145.5001'], ['-1'], ['1e3'], [' 1'], [1.5], [-1], ['1,5']])('rejects %s', (input) => {
    expect(MoneyInput.safeParse(input).success).toBe(false);
  });
});

describe('formatReward', () => {
  it('states discount values and keeps names for service and custom rewards', () => {
    expect(formatReward({ type: 'discount_percent', name: 'n', discountBp: 2000 }, 'en')).toBe('20% off');
    expect(formatReward({ type: 'discount_percent', name: 'n', discountBp: 1250 }, 'fr')).toBe('12,5 % de réduction');
    expect(formatReward({ type: 'discount_amount', name: 'n', amountMinor: 20000 }, 'en')).toBe('20.000 TND off');
    expect(formatReward({ type: 'free_service', name: 'Coupe offerte' }, 'fr')).toBe('Coupe offerte');
    expect(formatReward({ type: 'custom', name: 'Gift' }, 'ar')).toBe('Gift');
  });
  it('percentToBp has no float drift', () => {
    expect(percentToBp(12.34)).toBe(1234);
    expect(percentToBp(0.01)).toBe(1);
    expect(percentToBp(100)).toBe(10000);
  });
});
