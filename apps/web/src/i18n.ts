import { setupI18n } from '@lp/ui';
import { ar } from './locales/ar.js';
import { en } from './locales/en.js';
import { fr } from './locales/fr.js';

/**
 * Business-app strings (fr default, ar RTL, en). Generic wording only: "business", "visit", "service",
 * "staff member" (plan §21.1) — never an industry term, and nothing that implies booking or POS (§1.5).
 * en and ar are typed against fr, so a missing key fails the typecheck.
 */
export const resources = {
  fr: { translation: fr },
  ar: { translation: ar },
  en: { translation: en },
} as const;

export const initI18n = () => setupI18n(resources);
