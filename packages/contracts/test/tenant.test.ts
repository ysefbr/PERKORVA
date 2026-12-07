import { describe, expect, it } from 'vitest';
import {
  BrandingColorsSchema,
  canonicalCardThemeId,
  CARD_THEMES,
  contrastRatio,
  DEFAULT_CARD_THEME_ID,
  themesForCategory,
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

  it('provides the 9 object-based card themes, all passing WCAG AA contrast', () => {
    expect(CARD_THEMES.filter((t) => t.category === 'general').map((t) => t.id)).toEqual(['kraft-punch', 'zellige', 'awning', 'chalkboard', 'bauhaus', 'riso', 'receipt', 'deco-arch', 'terrazzo']);
    expect(DEFAULT_CARD_THEME_ID).toBe('receipt');
    for (const theme of CARD_THEMES) {
      expect(BrandingColorsSchema.safeParse({ themeId: theme.id, primaryColor: theme.primaryColor, foregroundColor: theme.foregroundColor, labelColor: theme.labelColor }).success).toBe(true);
    }
  });

  const byCategory = (c: string) => CARD_THEMES.filter((t) => t.category === c);

  it('every category with themes has exactly nine', () => {
    for (const c of new Set(CARD_THEMES.map((t) => t.category))) expect(byCategory(c), c).toHaveLength(9);
    expect(byCategory('barbershop')).toHaveLength(9);
    expect(byCategory('coffee_shop')).toHaveLength(9);
    expect(byCategory('hair_beauty_salon')).toHaveLength(9);
    expect(byCategory('nail_studio')).toHaveLength(9);
    expect(byCategory('spa_wellness')).toHaveLength(9);
    expect(byCategory('massage_center')).toHaveLength(9);
    expect(byCategory('car_wash_detailing')).toHaveLength(9);
    expect(byCategory('fitness_studio')).toHaveLength(9);
  });

  it('themes in one category are not colour swaps', () => {
    for (const c of new Set(CARD_THEMES.map((t) => t.category))) {
      const themes = byCategory(c);
      expect(new Set(themes.map((t) => t.layout)).size, c).toBeGreaterThanOrEqual(7);
      expect(new Set(themes.map((t) => `${t.layout}|${t.motif}`)).size, c).toBe(9);
      expect(new Set(themes.map((t) => t.stampShape)).size, c).toBeGreaterThanOrEqual(2);
    }
  });

  it('theme ids are unique and at most 40 characters', () => {
    const ids = CARD_THEMES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id.length, id).toBeLessThanOrEqual(40);
  });

  it('themesForCategory lists own category, then General, then the rest', () => {
    expect(themesForCategory('pet_grooming')[0]!.category).toBe('general');
    expect(themesForCategory(undefined)[0]!.category).toBe('general');
    expect(themesForCategory('barbershop')).toHaveLength(CARD_THEMES.length);
  });

  it('a theme saved under a previous category is still found', () => {
    expect(themesForCategory('fitness_studio').some((t) => t.id === 'receipt')).toBe(true);
    expect(canonicalCardThemeId('receipt')).toBe('receipt');
  });

  it('maps theme ids saved before the redesign onto a current theme', () => {
    const current = new Set<string>(CARD_THEMES.map((t) => t.id));
    for (const legacy of ['obsidian-cyan', 'emerald-lounge', 'midnight-gold', 'espresso-leather', 'ocean-deep', 'crimson-velvet', 'arctic-minimal', 'graphite-copper', 'forest-sage']) {
      expect(current.has(canonicalCardThemeId(legacy)!)).toBe(true);
    }
    expect(canonicalCardThemeId('arctic-minimal')).toBe('receipt');
    expect(canonicalCardThemeId('zellige')).toBe('zellige');
    expect(canonicalCardThemeId('no-such-theme')).toBeUndefined();
    expect(canonicalCardThemeId(undefined)).toBeUndefined();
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
