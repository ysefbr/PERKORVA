import { setupI18n } from '@lp/ui';

export const resources = {
  fr: {
    translation: {
      common: { language: 'Langue' },
      app: { title: 'Console plateforme', status: 'Version de fondation. La connexion (avec MFA) arrive à la phase 2.' },
    },
  },
  ar: {
    translation: {
      common: { language: 'اللغة' },
      app: { title: 'لوحة إدارة المنصة', status: 'نسخة الأساس. تسجيل الدخول (مع المصادقة الثنائية) في المرحلة الثانية.' },
    },
  },
  en: {
    translation: {
      common: { language: 'Language' },
      app: { title: 'Platform console', status: 'Foundation build. Sign-in (with MFA) arrives in Phase 2.' },
    },
  },
} as const;

export const initI18n = () => setupI18n(resources);
