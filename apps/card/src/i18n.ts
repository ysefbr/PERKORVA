import { setupI18n } from '@lp/ui';

/**
 * Customer-card strings. Threshold-reward wording only (plan §11.17): progress toward the next
 * reward — never "balance", "catalog" or "spend your points".
 */
export const resources = {
  fr: {
    translation: {
      common: { language: 'Langue' },
      app: { title: 'Ma carte de fidélité', hint: 'Ouvrez votre carte depuis le lien envoyé par votre commerce.' },
    },
  },
  ar: {
    translation: {
      common: { language: 'اللغة' },
      app: { title: 'بطاقة الولاء الخاصة بي', hint: 'افتح بطاقتك من الرابط الذي أرسله لك النشاط التجاري.' },
    },
  },
  en: {
    translation: {
      common: { language: 'Language' },
      app: { title: 'My loyalty card', hint: 'Open your card from the link the business gave you.' },
    },
  },
} as const;

export const initI18n = () => setupI18n(resources);
