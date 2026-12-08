import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, directionOf, initialLocale, isLocale, LOCALES, localeShortName } from '../src/i18n.js';

describe('i18n foundation (plan D-20, §21.1)', () => {
  it('supports fr (default), ar and en', () => {
    expect(LOCALES).toEqual(['fr', 'ar', 'en']);
    expect(DEFAULT_LOCALE).toBe('fr');
  });

  it('uses RTL only for Arabic', () => {
    expect(directionOf('ar')).toBe('rtl');
    expect(directionOf('fr')).toBe('ltr');
    expect(directionOf('en')).toBe('ltr');
  });

  it('restores a stored locale and ignores unknown values', () => {
    expect(initialLocale({ getItem: () => 'ar' })).toBe('ar');
    expect(initialLocale({ getItem: () => 'de' })).toBe('fr');
    expect(initialLocale(null)).toBe('fr');
    expect(isLocale('en')).toBe(true);
    expect(isLocale(42)).toBe(false);
  });

  it('has a short name for each language, for the compact switcher on phones', () => {
    expect(LOCALES.map(localeShortName)).toEqual(['FR', 'AR', 'EN']);
  });
});
