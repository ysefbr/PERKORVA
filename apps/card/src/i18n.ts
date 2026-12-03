import { setupI18n } from '@lp/ui';

/**
 * Customer-card strings. Threshold-reward wording only (plan §11.17): progress toward the next
 * reward — never "balance", "catalog" or "spend your points".
 */
export const resources = {
  fr: {
    translation: {
      common: { language: 'Langue', loading: 'Chargement…' },
      app: { title: 'Ma carte de fidélité', hint: 'Ouvrez votre carte depuis le lien envoyé par votre commerce.' },
      card: {
        hello: 'Bonjour {{name}}',
        memberCode: 'Code membre',
        qrLabel: 'Mon code QR de fidélité',
        show: 'Montrez ce code à chaque passage.',
        progress: '{{earned}} sur {{required}} {{unit}} avant : {{reward}}',
        paused: 'Le programme est en pause : vos récompenses restent utilisables.',
        rewards: 'Vos récompenses',
        until: 'Jusqu’au {{date}}',
      },
      errors: {
        GENERIC: 'Un problème est survenu. Réessayez plus tard.',
        NETWORK_ERROR: 'Connexion impossible. Vérifiez votre réseau.',
        CARD_NOT_FOUND: 'Cette carte est introuvable. Vérifiez le lien reçu.',
        CARD_TOKEN_MALFORMED: 'Ce lien de carte est incomplet. Vérifiez le lien reçu.',
        CARD_LINK_REPLACED: 'Ce lien a été remplacé. Demandez le nouveau lien à votre commerce.',
        CARD_INACTIVE: 'Cette carte n’est plus active. Renseignez-vous auprès de votre commerce.',
        PROGRAM_ENDED: 'Le programme de fidélité de ce commerce est terminé.',
        RATE_LIMITED: 'Trop de tentatives. Patientez un instant.',
      },
    },
  },
  ar: {
    translation: {
      common: { language: 'اللغة', loading: 'جارٍ التحميل…' },
      app: { title: 'بطاقة الولاء الخاصة بي', hint: 'افتح بطاقتك من الرابط الذي أرسله لك النشاط التجاري.' },
      card: {
        hello: 'مرحبًا {{name}}',
        memberCode: 'رمز العضو',
        qrLabel: 'رمز QR الخاص ببطاقة الولاء',
        show: 'اعرض هذا الرمز في كل زيارة.',
        progress: '{{earned}} من {{required}} {{unit}} قبل: {{reward}}',
        paused: 'البرنامج متوقف مؤقتًا: تبقى مكافآتك صالحة.',
        rewards: 'مكافآتك',
        until: 'حتى {{date}}',
      },
      errors: {
        GENERIC: 'حدث خطأ. حاول مرة أخرى لاحقًا.',
        NETWORK_ERROR: 'تعذّر الاتصال. تحقّق من الشبكة.',
        CARD_NOT_FOUND: 'لم يتم العثور على هذه البطاقة. تحقّق من الرابط الذي استلمته.',
        CARD_TOKEN_MALFORMED: 'رابط البطاقة غير مكتمل. تحقّق من الرابط الذي استلمته.',
        CARD_LINK_REPLACED: 'تم استبدال هذا الرابط. اطلب الرابط الجديد من النشاط التجاري.',
        CARD_INACTIVE: 'هذه البطاقة لم تعد مفعّلة. استفسر لدى النشاط التجاري.',
        PROGRAM_ENDED: 'انتهى برنامج الولاء لدى هذا النشاط التجاري.',
        RATE_LIMITED: 'محاولات كثيرة. انتظر قليلًا.',
      },
    },
  },
  en: {
    translation: {
      common: { language: 'Language', loading: 'Loading…' },
      app: { title: 'My loyalty card', hint: 'Open your card from the link the business gave you.' },
      card: {
        hello: 'Hello {{name}}',
        memberCode: 'Member code',
        qrLabel: 'My loyalty QR code',
        show: 'Show this code on every visit.',
        progress: '{{earned}} of {{required}} {{unit}} before: {{reward}}',
        paused: 'The program is paused: your rewards stay valid.',
        rewards: 'Your rewards',
        until: 'Until {{date}}',
      },
      errors: {
        GENERIC: 'Something went wrong. Please try again later.',
        NETWORK_ERROR: 'Cannot connect. Check your network.',
        CARD_NOT_FOUND: 'This card was not found. Check the link you received.',
        CARD_TOKEN_MALFORMED: 'This card link is incomplete. Check the link you received.',
        CARD_LINK_REPLACED: 'This link was replaced. Ask the business for the new link.',
        CARD_INACTIVE: 'This card is no longer active. Please ask the business.',
        PROGRAM_ENDED: 'This business’s loyalty program has ended.',
        RATE_LIMITED: 'Too many attempts. Please wait a moment.',
      },
    },
  },
} as const;

export const initI18n = () => setupI18n(resources);
