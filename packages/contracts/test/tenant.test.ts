import { describe, expect, it } from 'vitest';
import {
  BrandingColorsSchema,
  CARD_THEMES,
  contrastRatio,
  DEFAULT_TENANT_SETTINGS,
  OpeningHoursSchema,
  pickLocalized,
  SLUG,
  TenantSettingsPatchSchema,
  TenantSettingsV2Schema,
} from '../src/tenant.js';
import { money } from '../src/money.js';

describe('tenant contracts', () => {
  it('computes WCAG contrast', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
  });

  it('rejects low-contrast branding on the offending field', () => {
    expect(BrandingColorsSchema.safeParse({ primaryColor: '#1A1A2E', foregroundColor: '#FFFFFF' }).success).toBe(true);
    const bad = BrandingColorsSchema.safeParse({ primaryColor: '#1A1A2E', foregroundColor: '#FFFFFF', labelColor: '#222222' });
    expect(bad.success).toBe(false);
    expect(bad.error!.issues[0]!.path).toEqual(['labelColor']);
    expect(BrandingColorsSchema.safeParse({ primaryColor: 'red', foregroundColor: '#FFFFFF' }).success).toBe(false);
  });

  it('provides 9 distinct card themes that all pass WCAG AA contrast', () => {
    expect(CARD_THEMES).toHaveLength(9);
    const ids = new Set(CARD_THEMES.map((t) => t.id));
    expect(ids.size).toBe(9);
    for (const theme of CARD_THEMES) {
      expect(BrandingColorsSchema.safeParse({ themeId: theme.id, primaryColor: theme.primaryColor, foregroundColor: theme.foregroundColor, labelColor: theme.labelColor }).success).toBe(true);
    }
  });

  it('defaults satisfy settings V2; the patch schema forbids schemaVersion and unknown keys', () => {
    expect(TenantSettingsV2Schema.parse(DEFAULT_TENANT_SETTINGS)).toEqual(DEFAULT_TENANT_SETTINGS);
    expect(TenantSettingsPatchSchema.safeParse({ schemaVersion: 3 }).success).toBe(false);
    expect(TenantSettingsPatchSchema.safeParse({ foo: 1 }).success).toBe(false);
    expect(TenantSettingsPatchSchema.safeParse({ staffVoidWindowMinutes: 61 }).success).toBe(false);
  });

  it('validates opening hours', () => {
    expect(OpeningHoursSchema.safeParse({ mon: [{ open: '09:00', close: '12:00' }, { open: '14:00', close: '19:00' }] }).success).toBe(true);
    expect(OpeningHoursSchema.safeParse({ mon: [{ open: '19:00', close: '09:00' }] }).success).toBe(false);
    expect(OpeningHoursSchema.safeParse({ funday: [] }).success).toBe(false);
    expect(OpeningHoursSchema.safeParse({ tue: [{ open: '24:00', close: '25:00' }] }).success).toBe(false);
  });

  it('slug rule: 3–40 chars, lowercase, single hyphens', () => {
    for (const ok of ['abc', 'salon-ali', 'a1-b2-c3']) expect(SLUG.test(ok)).toBe(true);
    for (const bad of ['ab', '-abc', 'abc-', 'a--b', 'Salon', 'a_b', 'x'.repeat(41)]) expect(SLUG.test(bad)).toBe(false);
  });

  it('localized text falls back to French; money keeps integers', () => {
    expect(pickLocalized({ fr: 'Coupe', ar: 'قص' }, 'ar')).toBe('قص');
    expect(pickLocalized({ fr: 'Coupe' }, 'en')).toBe('Coupe');
    expect(money('29000')).toEqual({ amountMinor: 29000, currency: 'TND' });
    expect(money(null)).toBeNull();
    expect(() => money('1e20')).toThrow(RangeError);
  });
});
