import { describe, expect, it } from 'vitest';
import {
  EntitlementMap,
  FullEntitlementMap,
  PLATFORM_PERMISSIONS,
  PLATFORM_ROLE_PERMISSIONS,
  TaxRules,
  divRoundHalfUp,
  lineTax,
  platformPermissionsFor,
  prorate,
  taxRuleOn,
} from '../src/index.js';

describe('divRoundHalfUp (§15.2)', () => {
  it.each([
    [0, 7, 0],
    [5, 10, 1], // 0.5 → 1
    [4, 10, 0], // 0.4 → 0
    [15, 10, 2], // 1.5 → 2
    [25, 10, 3], // 2.5 → 3 (half up, not banker's)
    [14999, 10000, 1],
    [15000, 10000, 2],
    [1, 3, 0],
    [2, 3, 1],
  ])('%i / %i → %i', (n, d, r) => expect(divRoundHalfUp(n, d)).toBe(r));

  it('rejects negative numerators, zero denominators and unsafe inputs', () => {
    expect(() => divRoundHalfUp(-1, 2)).toThrow(RangeError);
    expect(() => divRoundHalfUp(1, 0)).toThrow(RangeError);
    expect(() => divRoundHalfUp(0.5, 1)).toThrow(RangeError);
  });

  it('is exact beyond 2^53 intermediate products', () => {
    expect(divRoundHalfUp(2n ** 60n + 1n, 2n ** 10n)).toBe(Number(2n ** 50n));
  });
});

describe('lineTax (§15.2)', () => {
  it.each([
    [1, 59000, 1900, 11210], // 59 TND at 19 %
    [1, 29000, 1900, 5510],
    [1, 1, 1900, 0], // 0.19 → 0
    [3, 1, 1900, 1], // 0.57 → 1
    [1, 50, 1000, 5], // exactly 5
    [1, 5, 1000, 1], // 0.5 → 1
    [2, 12345, 700, 1728], // 1728.3
    [1, 99999, 0, 0],
  ])('qty %i × %i at %i bp → %i', (q, p, bp, tax) => expect(lineTax(q, p, bp)).toBe(tax));

  it('negates the tax of credit lines so equal credit and charge cancel', () => {
    expect(lineTax(1, -5, 1000)).toBe(-1);
    expect(lineTax(1, -59000, 1900) + lineTax(1, 59000, 1900)).toBe(0);
  });

  it('rejects invalid quantities and rates', () => {
    expect(() => lineTax(0, 100, 1900)).toThrow(RangeError);
    expect(() => lineTax(1, 100, 10001)).toThrow(RangeError);
  });
});

describe('prorate (§15.2)', () => {
  const MONTH = 30 * 86400;
  it.each([
    [59000, MONTH, MONTH, 59000],
    [59000, 0, MONTH, 0],
    [59000, MONTH / 2, MONTH, 29500],
    [29000, 10 * 86400, MONTH, 9667], // 9666.67
    [29000, 86400, MONTH, 967], // 966.67
    [1, 1, 2, 1], // 0.5 → 1
  ])('%i × %i / %i → %i', (p, r, per, out) => expect(prorate(p, r, per)).toBe(out));

  it('rejects remaining time outside the period', () => {
    expect(() => prorate(100, MONTH + 1, MONTH)).toThrow(RangeError);
    expect(() => prorate(100, -1, MONTH)).toThrow(RangeError);
  });
});

describe('entitlement registry validation (§15.8)', () => {
  it('accepts known keys with typed values', () => {
    expect(EntitlementMap.safeParse({ customers_limit: 100, earning_models: ['per_visit'], export: true }).success).toBe(true);
    expect(EntitlementMap.safeParse({ customers_limit: null }).success).toBe(true);
  });
  it('rejects unknown keys, wrong types, unknown and duplicate earning models', () => {
    expect(EntitlementMap.safeParse({ unknown_key: 1 }).success).toBe(false);
    expect(EntitlementMap.safeParse({ customers_limit: -1 }).success).toBe(false);
    expect(EntitlementMap.safeParse({ customers_limit: '5' }).success).toBe(false);
    expect(EntitlementMap.safeParse({ export: 'yes' }).success).toBe(false);
    expect(EntitlementMap.safeParse({ earning_models: ['per_hour'] }).success).toBe(false);
    expect(EntitlementMap.safeParse({ earning_models: ['per_visit', 'per_visit'] }).success).toBe(false);
    expect(EntitlementMap.safeParse({ earning_models: [] }).success).toBe(false);
  });
  it('requires every key in a full map', () => {
    expect(FullEntitlementMap.safeParse({ customers_limit: 1 }).success).toBe(false);
  });
});

describe('tax rules (§15.1, EXT-05)', () => {
  const rule = (effectiveFrom: string, vatRateBp: number) => ({ effectiveFrom, vatRateBp, stampDutyMinor: 1000, rounding: 'half_up' as const, confirmed: false, confirmedBy: null, confirmedAt: null, mentions: [] });
  it('picks the latest rule effective on the date', () => {
    const rules = TaxRules.parse([rule('2026-01-01', 1900), rule('2027-01-01', 1300)]);
    expect(taxRuleOn(rules, '2026-12-31')?.vatRateBp).toBe(1900);
    expect(taxRuleOn(rules, '2027-01-01')?.vatRateBp).toBe(1300);
    expect(taxRuleOn(rules, '2025-06-01')).toBeNull();
  });
  it('rejects malformed rules', () => {
    expect(TaxRules.safeParse([]).success).toBe(false);
    expect(TaxRules.safeParse([{ ...rule('2026-01-01', 1900), rounding: 'bankers' }]).success).toBe(false);
  });
});

describe('platform permission matrix (§6.3)', () => {
  it('matches the plan for support and billing admins', () => {
    const support = platformPermissionsFor(['support']);
    expect(support.has('platform:revenue')).toBe(false);
    expect(support.has('platform:billing')).toBe(false);
    const billing = platformPermissionsFor(['billing_admin']);
    expect(billing.has('platform:tenant_data:read')).toBe(false);
    expect(billing.has('platform:billing')).toBe(true);
    expect(billing.has('platform:plans')).toBe(false);
    expect(PLATFORM_ROLE_PERMISSIONS.super_admin).toEqual(PLATFORM_PERMISSIONS);
  });
});
