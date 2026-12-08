import i18next, { type Resource } from 'i18next';
import { initReactI18next } from 'react-i18next';

/** Supported locales (plan D-20, DEC-18): French default, Arabic (RTL), English optional. */
export const LOCALES = ['fr', 'ar', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'fr';
const RTL_LOCALES: ReadonlySet<Locale> = new Set(['ar']);

/** Two-letter name for the compact language switcher on phones. */
export const localeShortName = (locale: Locale): string => locale.toUpperCase();

export const isLocale = (v: unknown): v is Locale => typeof v === 'string' && (LOCALES as readonly string[]).includes(v);

export function directionOf(locale: Locale): 'rtl' | 'ltr' {
  return RTL_LOCALES.has(locale) ? 'rtl' : 'ltr';
}

/** Applies lang + dir on <html> so logical CSS properties and mirrored icons follow the locale. */
export function applyDocumentLocale(locale: Locale, doc: Document = document): void {
  doc.documentElement.lang = locale;
  doc.documentElement.dir = directionOf(locale);
}

const STORAGE_KEY = 'lp.locale';

export function initialLocale(storage: Pick<Storage, 'getItem'> | null = globalThis.localStorage ?? null): Locale {
  const stored = storage?.getItem(STORAGE_KEY);
  return isLocale(stored) ? stored : DEFAULT_LOCALE;
}

/** Initializes i18next for one app with its own resources. Keys missing in ar/en fall back to fr. */
export async function setupI18n(resources: Resource, locale: Locale = initialLocale()) {
  await i18next.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: DEFAULT_LOCALE,
    supportedLngs: [...LOCALES],
    interpolation: { escapeValue: false }, // React escapes output
    returnNull: false,
  });
  applyDocumentLocale(locale);
  i18next.on('languageChanged', (lng) => {
    if (isLocale(lng)) {
      applyDocumentLocale(lng);
      globalThis.localStorage?.setItem(STORAGE_KEY, lng);
    }
  });
  return i18next;
}
