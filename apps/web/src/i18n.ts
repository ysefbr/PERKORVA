import { setupI18n } from '@lp/ui';

/**
 * Business-app strings. Generic wording only: "business", "visit", "service", "staff member"
 * (plan §21.1) — never an industry term, and nothing that implies booking or POS (§1.5).
 */
export const resources = {
  fr: {
    translation: {
      common: { language: 'Langue' },
      app: {
        title: 'Espace entreprise',
        tagline: 'Récompensez vos clients après chaque visite.',
        status: 'Version de fondation. La connexion arrive à la phase 2.',
      },
    },
  },
  ar: {
    translation: {
      common: { language: 'اللغة' },
      app: {
        title: 'مساحة النشاط التجاري',
        tagline: 'كافئ عملاءك بعد كل زيارة.',
        status: 'نسخة الأساس. تسجيل الدخول في المرحلة الثانية.',
      },
    },
  },
  en: {
    translation: {
      common: { language: 'Language' },
      app: {
        title: 'Business workspace',
        tagline: 'Reward your customers after every visit.',
        status: 'Foundation build. Sign-in arrives in Phase 2.',
      },
    },
  },
} as const;

export const initI18n = () => setupI18n(resources);
