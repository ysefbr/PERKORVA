import { setupI18n } from '@lp/ui';
import { p10 } from './i18n-p10.js';
import { p11 } from './i18n-p11.js';

/** Platform console strings (fr default, ar with RTL, en). Desktop-first (plan §24). */
const fr = {
  common: {
    language: 'Langue', loading: 'Chargement…', cancel: 'Annuler', confirm: 'Confirmer', close: 'Fermer', save: 'Enregistrer', reset: 'Rétablir', search: 'Rechercher',
    status: 'Statut', any: 'Tous', empty: 'Rien à afficher.', more: 'Afficher plus', reason: 'Motif', reasonHint: 'Au moins 5 caractères ; enregistré dans le journal d’audit.',
    yes: 'Oui', no: 'Non', edit: 'Modifier', next: 'Suivant', back: 'Retour',
  },
  app: { title: 'Console plateforme', noScreens: 'Aucun écran disponible pour votre rôle dans cette version.' },
  signIn: { email: 'E-mail', password: 'Mot de passe', totp: 'Code de l’application d’authentification', submit: 'Se connecter' },
  reauth: { title: 'Confirmez votre identité', body: 'Cette action exige votre mot de passe et un code d’authentification récent.' },
  nav: { main: 'Navigation principale', menu: 'Menu', signOut: 'Se déconnecter', subscriptions: 'Abonnements', payments: 'Paiements', invoices: 'Factures et avoirs', plans: 'Offres' },
  roles: { super_admin: 'Super admin', support: 'Support', billing_admin: 'Facturation' },
  errors: {
    generic: 'Une erreur est survenue. Réessayez.', NETWORK_ERROR: 'Connexion impossible.', INVALID_CREDENTIALS: 'Identifiants ou code incorrects.', FORBIDDEN: 'Action non autorisée pour votre rôle.',
    UNAUTHENTICATED: 'Session expirée. Reconnectez-vous.', REAUTH_REQUIRED: 'Confirmez votre identité pour continuer.', INVALID_MFA_CODE: 'Code incorrect.', MFA_REQUIRED: 'Code requis.',
    ACCOUNT_LOCKED: 'Compte temporairement bloqué.', RATE_LIMITED: 'Trop de tentatives. Patientez.', VALIDATION_FAILED: 'Vérifiez les champs.', ENTITLEMENT_INVALID: 'Droits invalides : vérifiez les valeurs signalées.',
    PLAN_NOT_FOUND: 'Offre introuvable.', SUBSCRIPTION_NOT_FOUND: 'Abonnement introuvable.', INVOICE_NOT_FOUND: 'Facture introuvable.', INVOICE_NOT_OPEN: 'Cette facture n’est pas (ou plus) ouverte.',
    PAYMENT_REFERENCE_EXISTS: 'Cette référence est déjà enregistrée pour cette entreprise.', PAYMENT_REPORT_NOT_WAITING: 'Ce signalement a déjà été traité.', PAYMENT_REPORT_NOT_FOUND: 'Signalement introuvable.', PAYMENT_NOT_REFUNDABLE: 'Ce paiement ne peut pas être remboursé.', REFUND_EXCEEDS_AMOUNT: 'Montant supérieur au remboursable.',
    REFUND_NOT_APPLICABLE: 'Remboursement par la passerelle indisponible : choisissez un remboursement manuel.', CREDIT_EXCEEDS_INVOICE: 'Montant supérieur au maximum de l’avoir.',
    TAX_RULES_UNCONFIRMED: 'Règles fiscales ou identité du vendeur non confirmées : documents bloqués (EXT-05, DEC-03).', DOWNGRADE_EXCEEDS_USAGE: 'L’utilisation dépasse cette offre ({{key}}).',
    INVALID_TRANSITION: 'Impossible dans l’état actuel.', NAME_TAKEN: 'Ce code existe déjà.', PAYMENT_EVENT_NOT_FOUND: 'Événement introuvable.',
  },
  subStatus: { incomplete: 'en attente de paiement', trialing: 'essai', active: 'active', past_due: 'en retard', suspended: 'suspendue', cancelled: 'résiliée', expired: 'expirée' },
  interval: { month: 'mensuel', year: 'annuel' },
  subs: {
    period: 'période du {{from}} au {{to}}', pending: 'Changement prévu : {{plan}} ({{interval}}).', trialEnd: 'Fin de l’essai', plan: 'Offre', planHint: 'Sans prorata ; refusé si l’utilisation dépasse l’offre.',
    overridesExpire: 'Fin des dérogations', overridesExpireHint: 'Vide = sans limite de durée.', overrides: 'Dérogations', searchHint: 'Nom ou adresse', business: 'Entreprise', dates: 'Échéance',
    cancelling: 'résiliation en fin de période', trialUntil: 'essai jusqu’au {{date}}', until: 'jusqu’au {{date}}', overridesUntil: 'jusqu’au {{date}}',
  },
  ent: {
    key: 'Droit', plan: 'Offre', value: 'Valeur', override: 'Déroger', unlimited: 'illimité', customers_limit: 'Clients', seats_limit: 'Utilisateurs', branches_limit: 'Établissements', services_limit: 'Services',
    earning_models: 'Règles de points', custom_branding: 'Couleurs personnalisées', apple_wallet: 'Apple Wallet', google_wallet: 'Google Wallet', analytics_advanced: 'Statistiques avancées', notifications: 'Notifications', export: 'Export clients',
  },
  models: { per_visit: 'par visite', per_service: 'par service', per_amount: 'par montant' },
  plans: {
    edit: 'Modifier {{name}}', new: 'Nouvelle offre', code: 'Code', codeHint: 'Minuscules, chiffres, _ ; non modifiable.', name: 'Nom', monthly: 'Prix mensuel HT', annual: 'Prix annuel HT', priceHint: 'En TND, ex. 59.000 ; vide = non proposé.',
    trialDays: 'Jours d’essai', active: 'active', retired: 'retirée', public: 'Visible à l’inscription', entitlements: 'Droits', priceConfirmTitle: 'Changer le prix',
    priceConfirm: 'Prix {{from}} → {{to}}. Le nouveau prix s’applique aux nouveaux abonnements et aux renouvellements après préavis ; {{count}} abonnement(s) en cours. Une confirmation d’identité est demandée.',
    note: 'Les prix et limites sont des données (DEC-11) ; les offres sont identiques pour toutes les activités.', live: 'Abonnements', hidden: 'masquée',
  },
  payments: {
    amount: 'Montant (TND)', method: 'Moyen', reference: 'Référence', referenceHint: 'Référence du virement, du reçu ou du chèque.', receivedAt: 'Reçu le',
    tabs: { to_confirm: 'À confirmer', needs_review: 'À vérifier', pending: 'En cours', failed: 'Échoués', succeeded: 'Reçus', refunds: 'Remboursements', events: 'Notifications passerelle' },
    manual: {
      open: 'Enregistrer un paiement', title: 'Paiement manuel', invoice: 'Numéro de facture', invoiceHint: 'Ex. INV-2027-000042 (référence du virement).', notFound: 'Aucune facture trouvée.',
      due: 'reste à payer {{amount}}', mismatch: 'Le montant diffère du reste à payer : le paiement sera placé « à vérifier » sans activer le compte.', submit: 'Enregistrer le paiement',
      result: { activated: 'Paiement enregistré : facture payée, compte actif.', needs_review: 'Paiement enregistré mais à vérifier (montant ou facture).', already_settled: 'Déjà réglé.', not_found: 'Paiement introuvable.' },
    },
    reports: {
      intro: 'Virements signalés par les entreprises (« J’ai payé »). Vérifiez-les sur le relevé bancaire, puis confirmez ou refusez.',
      empty: 'Aucun virement à confirmer.', due: 'montant dû {{amount}}', line: 'Virement du {{date}} · réf. {{reference}} · signalé par {{by}} le {{at}}',
      amountDiffers: 'Le montant signalé diffère du montant dû : corrigez-le d’après le relevé avant de confirmer.', notOpen: 'Cette facture n’est plus ouverte : refusez le signalement.',
      confirm: 'Confirmer', reject: 'Refuser', confirmHint: 'Saisissez le montant, la référence et la date figurant sur le relevé bancaire.', confirmSubmit: 'Confirmer le paiement',
      reason: 'Motif', reasonHint: 'Envoyé à l’entreprise (au moins 5 caractères).', rejectSubmit: 'Refuser le signalement', rejected: 'Signalement refusé ; l’entreprise est prévenue.',
    },
    refund: {
      action: 'Rembourser', title: 'Rembourser — {{number}}', max: 'Remboursable : {{amount}}.', note: 'Un avoir (série CN) est émis. Le statut du compte et les données de fidélité ne changent pas.',
      confirm: 'Rembourser {{amount}} à {{business}} ({{method}}) ?', submit: 'Rembourser', done: 'Remboursement enregistré ; avoir {{number}} émis.', line: 'Remboursé {{amount}} — avoir {{number}} — « {{reason}} »',
    },
  },
  method: { gateway: 'En ligne', manual_transfer: 'Virement', manual_cash: 'Espèces', manual_cheque: 'Chèque', provider: 'Via la passerelle' },
  paymentStatus: { pending: 'en cours', succeeded: 'reçu', failed: 'échoué', needs_review: 'à vérifier', refunded: 'remboursé', partially_refunded: 'remboursé en partie' },
  invoiceStatus: { draft: 'brouillon', issued: 'à payer', paid: 'payée', void: 'annulée', uncollectible: 'irrécouvrable' },
  events: { verification: 'Vérification', status: { pending: 'en attente', verified: 'vérifiée', rejected: 'rejetée', unmatched: 'sans correspondance' }, queued: 'Retraitement demandé.', attempts: 'tentatives : {{count}}', reprocess: 'Retraiter' },
  invoices: {
    issued: 'émise le {{date}}', specimen: 'spécimen', corrects: 'Rectifie {{number}}', void: 'Annuler la facture', creditNote: 'Émettre un avoir', line: 'Désignation', qty: 'Qté', unit: 'PU HT', vat: 'TVA', lineTotal: 'Total TTC',
    subtotal: 'Total HT', stamp: 'Timbre fiscal', total: 'Total TTC', paid: 'Payé', credited: 'Avoirs', creditNotes: 'Avoirs', voidTitle: 'Annuler {{number}}', creditTitle: 'Avoir sur {{number}}',
    voidBody: 'La facture garde son numéro et reste visible avec le motif. Les paiements en ligne en cours échouent.', creditBody: 'Sans mouvement d’argent (utilisez « Rembourser » pour rembourser). Maximum : {{max}}.',
    searchHint: 'Numéro ou entreprise', type: 'Type', typeInvoice: 'Facture', typeCredit: 'Avoir', number: 'Numéro', date: 'Date',
  },
};

type Messages = typeof fr;

const en: Messages = {
  common: {
    language: 'Language', loading: 'Loading…', cancel: 'Cancel', confirm: 'Confirm', close: 'Close', save: 'Save', reset: 'Reset', search: 'Search',
    status: 'Status', any: 'All', empty: 'Nothing to show.', more: 'Show more', reason: 'Reason', reasonHint: 'At least 5 characters; stored in the audit log.',
    yes: 'Yes', no: 'No', edit: 'Edit', next: 'Next', back: 'Back',
  },
  app: { title: 'Platform console', noScreens: 'No screens for your role in this version.' },
  signIn: { email: 'Email', password: 'Password', totp: 'Authenticator app code', submit: 'Sign in' },
  reauth: { title: 'Confirm your identity', body: 'This action needs your password and a fresh authenticator code.' },
  nav: { main: 'Main navigation', menu: 'Menu', signOut: 'Sign out', subscriptions: 'Subscriptions', payments: 'Payments', invoices: 'Invoices and credit notes', plans: 'Plans' },
  roles: { super_admin: 'Super admin', support: 'Support', billing_admin: 'Billing' },
  errors: {
    generic: 'Something went wrong. Try again.', NETWORK_ERROR: 'Cannot connect.', INVALID_CREDENTIALS: 'Incorrect credentials or code.', FORBIDDEN: 'Not allowed for your role.',
    UNAUTHENTICATED: 'Session expired. Sign in again.', REAUTH_REQUIRED: 'Confirm your identity to continue.', INVALID_MFA_CODE: 'Incorrect code.', MFA_REQUIRED: 'Code required.',
    ACCOUNT_LOCKED: 'Account temporarily locked.', RATE_LIMITED: 'Too many attempts. Please wait.', VALIDATION_FAILED: 'Check the fields.', ENTITLEMENT_INVALID: 'Invalid entitlements: check the highlighted values.',
    PLAN_NOT_FOUND: 'Plan not found.', SUBSCRIPTION_NOT_FOUND: 'Subscription not found.', INVOICE_NOT_FOUND: 'Invoice not found.', INVOICE_NOT_OPEN: 'This invoice is not (or no longer) open.',
    PAYMENT_REFERENCE_EXISTS: 'This reference is already recorded for this business.', PAYMENT_REPORT_NOT_WAITING: 'This report was already handled.', PAYMENT_REPORT_NOT_FOUND: 'Report not found.', PAYMENT_NOT_REFUNDABLE: 'This payment cannot be refunded.', REFUND_EXCEEDS_AMOUNT: 'Amount above what can be refunded.',
    REFUND_NOT_APPLICABLE: 'Gateway refund unavailable: choose a manual refund.', CREDIT_EXCEEDS_INVOICE: 'Amount above the credit note maximum.',
    TAX_RULES_UNCONFIRMED: 'Tax rules or seller identity not confirmed: documents blocked (EXT-05, DEC-03).', DOWNGRADE_EXCEEDS_USAGE: 'Usage exceeds this plan ({{key}}).',
    INVALID_TRANSITION: 'Not possible in the current state.', NAME_TAKEN: 'This code already exists.', PAYMENT_EVENT_NOT_FOUND: 'Event not found.',
  },
  subStatus: { incomplete: 'awaiting payment', trialing: 'trial', active: 'active', past_due: 'overdue', suspended: 'suspended', cancelled: 'cancelled', expired: 'expired' },
  interval: { month: 'monthly', year: 'yearly' },
  subs: {
    period: 'period {{from}} to {{to}}', pending: 'Scheduled change: {{plan}} ({{interval}}).', trialEnd: 'Trial end', plan: 'Plan', planHint: 'No proration; refused when usage exceeds the plan.',
    overridesExpire: 'Overrides end', overridesExpireHint: 'Empty = no end date.', overrides: 'Overrides', searchHint: 'Name or address', business: 'Business', dates: 'Until',
    cancelling: 'cancels at period end', trialUntil: 'trial until {{date}}', until: 'until {{date}}', overridesUntil: 'until {{date}}',
  },
  ent: {
    key: 'Entitlement', plan: 'Plan', value: 'Value', override: 'Override', unlimited: 'unlimited', customers_limit: 'Customers', seats_limit: 'Users', branches_limit: 'Locations', services_limit: 'Services',
    earning_models: 'Points rules', custom_branding: 'Custom colours', apple_wallet: 'Apple Wallet', google_wallet: 'Google Wallet', analytics_advanced: 'Advanced analytics', notifications: 'Notifications', export: 'Customer export',
  },
  models: { per_visit: 'per visit', per_service: 'per service', per_amount: 'per amount' },
  plans: {
    edit: 'Edit {{name}}', new: 'New plan', code: 'Code', codeHint: 'Lowercase, digits, _; cannot change.', name: 'Name', monthly: 'Monthly price excl. tax', annual: 'Yearly price excl. tax', priceHint: 'In TND, e.g. 59.000; empty = not offered.',
    trialDays: 'Trial days', active: 'active', retired: 'retired', public: 'Shown at sign-up', entitlements: 'Entitlements', priceConfirmTitle: 'Change price',
    priceConfirm: 'Price {{from}} → {{to}}. The new price applies to new subscriptions and to renewals after notice; {{count}} live subscription(s). You will confirm your identity.',
    note: 'Prices and limits are data (DEC-11); plans are the same for every business category.', live: 'Subscriptions', hidden: 'hidden',
  },
  payments: {
    amount: 'Amount (TND)', method: 'Method', reference: 'Reference', referenceHint: 'Transfer, receipt or cheque reference.', receivedAt: 'Received on',
    tabs: { to_confirm: 'To confirm', needs_review: 'Needs review', pending: 'Pending', failed: 'Failed', succeeded: 'Received', refunds: 'Refunds', events: 'Gateway notifications' },
    manual: {
      open: 'Record a payment', title: 'Manual payment', invoice: 'Invoice number', invoiceHint: 'E.g. INV-2027-000042 (the transfer reference).', notFound: 'No invoice found.',
      due: 'amount due {{amount}}', mismatch: 'The amount differs from the amount due: the payment will need review and the account will not be activated.', submit: 'Record payment',
      result: { activated: 'Payment recorded: invoice paid, account active.', needs_review: 'Payment recorded but needs review (amount or invoice).', already_settled: 'Already settled.', not_found: 'Payment not found.' },
    },
    reports: {
      intro: 'Transfers reported by businesses (“I’ve paid”). Check them against the bank statement, then confirm or reject.',
      empty: 'No transfers to confirm.', due: 'amount due {{amount}}', line: 'Transfer on {{date}} · ref. {{reference}} · reported by {{by}} on {{at}}',
      amountDiffers: 'The reported amount differs from the amount due: correct it from the statement before confirming.', notOpen: 'This invoice is no longer open: reject the report.',
      confirm: 'Confirm', reject: 'Reject', confirmHint: 'Enter the amount, reference and date shown on the bank statement.', confirmSubmit: 'Confirm payment',
      reason: 'Reason', reasonHint: 'Sent to the business (at least 5 characters).', rejectSubmit: 'Reject report', rejected: 'Report rejected; the business is notified.',
    },
    refund: {
      action: 'Refund', title: 'Refund — {{number}}', max: 'Refundable: {{amount}}.', note: 'A credit note (CN series) is issued. The account status and loyalty data do not change.',
      confirm: 'Refund {{amount}} to {{business}} ({{method}})?', submit: 'Refund', done: 'Refund recorded; credit note {{number}} issued.', line: 'Refunded {{amount}} — credit note {{number}} — “{{reason}}”',
    },
  },
  method: { gateway: 'Online', manual_transfer: 'Bank transfer', manual_cash: 'Cash', manual_cheque: 'Cheque', provider: 'Through the gateway' },
  paymentStatus: { pending: 'pending', succeeded: 'received', failed: 'failed', needs_review: 'needs review', refunded: 'refunded', partially_refunded: 'partly refunded' },
  invoiceStatus: { draft: 'draft', issued: 'due', paid: 'paid', void: 'void', uncollectible: 'uncollectible' },
  events: { verification: 'Verification', status: { pending: 'pending', verified: 'verified', rejected: 'rejected', unmatched: 'unmatched' }, queued: 'Reprocessing requested.', attempts: 'attempts: {{count}}', reprocess: 'Reprocess' },
  invoices: {
    issued: 'issued {{date}}', specimen: 'specimen', corrects: 'Corrects {{number}}', void: 'Void invoice', creditNote: 'Issue credit note', line: 'Description', qty: 'Qty', unit: 'Unit excl. tax', vat: 'VAT', lineTotal: 'Total incl. tax',
    subtotal: 'Subtotal', stamp: 'Stamp duty', total: 'Total incl. tax', paid: 'Paid', credited: 'Credited', creditNotes: 'Credit notes', voidTitle: 'Void {{number}}', creditTitle: 'Credit note on {{number}}',
    voidBody: 'The invoice keeps its number and stays visible with the reason. Pending online payments fail.', creditBody: 'No money moves (use “Refund” to refund). Maximum: {{max}}.',
    searchHint: 'Number or business', type: 'Type', typeInvoice: 'Invoice', typeCredit: 'Credit note', number: 'Number', date: 'Date',
  },
};

const ar: Messages = {
  common: {
    language: 'اللغة', loading: 'جارٍ التحميل…', cancel: 'إلغاء', confirm: 'تأكيد', close: 'إغلاق', save: 'حفظ', reset: 'استرجاع', search: 'بحث',
    status: 'الحالة', any: 'الكل', empty: 'لا شيء للعرض.', more: 'عرض المزيد', reason: 'السبب', reasonHint: '5 أحرف على الأقل؛ يُسجَّل في سجل التدقيق.',
    yes: 'نعم', no: 'لا', edit: 'تعديل', next: 'التالي', back: 'رجوع',
  },
  app: { title: 'لوحة إدارة المنصة', noScreens: 'لا توجد شاشات لدورك في هذا الإصدار.' },
  signIn: { email: 'البريد الإلكتروني', password: 'كلمة المرور', totp: 'رمز تطبيق المصادقة', submit: 'تسجيل الدخول' },
  reauth: { title: 'أكّد هويتك', body: 'يتطلب هذا الإجراء كلمة المرور ورمز مصادقة حديثًا.' },
  nav: { main: 'التنقل الرئيسي', menu: 'القائمة', signOut: 'تسجيل الخروج', subscriptions: 'الاشتراكات', payments: 'المدفوعات', invoices: 'الفواتير والمذكرات الدائنة', plans: 'الباقات' },
  roles: { super_admin: 'مدير عام', support: 'الدعم', billing_admin: 'الفوترة' },
  errors: {
    generic: 'حدث خطأ. أعد المحاولة.', NETWORK_ERROR: 'تعذّر الاتصال.', INVALID_CREDENTIALS: 'بيانات الدخول أو الرمز غير صحيحة.', FORBIDDEN: 'غير مسموح لدورك.',
    UNAUTHENTICATED: 'انتهت الجلسة. سجّل الدخول من جديد.', REAUTH_REQUIRED: 'أكّد هويتك للمتابعة.', INVALID_MFA_CODE: 'رمز غير صحيح.', MFA_REQUIRED: 'الرمز مطلوب.',
    ACCOUNT_LOCKED: 'الحساب مقفل مؤقتًا.', RATE_LIMITED: 'محاولات كثيرة. انتظر قليلًا.', VALIDATION_FAILED: 'تحقق من الحقول.', ENTITLEMENT_INVALID: 'صلاحيات غير صالحة: تحقق من القيم المشار إليها.',
    PLAN_NOT_FOUND: 'الباقة غير موجودة.', SUBSCRIPTION_NOT_FOUND: 'الاشتراك غير موجود.', INVOICE_NOT_FOUND: 'الفاتورة غير موجودة.', INVOICE_NOT_OPEN: 'هذه الفاتورة غير مفتوحة.',
    PAYMENT_REFERENCE_EXISTS: 'هذا المرجع مسجّل مسبقًا لهذه المؤسسة.', PAYMENT_REPORT_NOT_WAITING: 'تمت معالجة هذا الإبلاغ مسبقًا.', PAYMENT_REPORT_NOT_FOUND: 'الإبلاغ غير موجود.', PAYMENT_NOT_REFUNDABLE: 'لا يمكن استرجاع هذه الدفعة.', REFUND_EXCEEDS_AMOUNT: 'المبلغ أكبر من القابل للاسترجاع.',
    REFUND_NOT_APPLICABLE: 'الاسترجاع عبر البوابة غير متاح: اختر استرجاعًا يدويًا.', CREDIT_EXCEEDS_INVOICE: 'المبلغ أكبر من الحد الأقصى للمذكرة الدائنة.',
    TAX_RULES_UNCONFIRMED: 'القواعد الجبائية أو هوية البائع غير مؤكدة: الوثائق محجوبة (EXT-05، DEC-03).', DOWNGRADE_EXCEEDS_USAGE: 'الاستخدام يتجاوز هذه الباقة ({{key}}).',
    INVALID_TRANSITION: 'غير ممكن في الحالة الحالية.', NAME_TAKEN: 'هذا الرمز موجود مسبقًا.', PAYMENT_EVENT_NOT_FOUND: 'الإشعار غير موجود.',
  },
  subStatus: { incomplete: 'في انتظار الدفع', trialing: 'تجريبي', active: 'نشط', past_due: 'متأخر', suspended: 'معلّق', cancelled: 'ملغى', expired: 'منتهٍ' },
  interval: { month: 'شهري', year: 'سنوي' },
  subs: {
    period: 'الفترة من {{from}} إلى {{to}}', pending: 'تغيير مبرمج: {{plan}} ({{interval}}).', trialEnd: 'نهاية الفترة التجريبية', plan: 'الباقة', planHint: 'دون تناسب؛ يُرفض إذا تجاوز الاستخدام الباقة.',
    overridesExpire: 'نهاية الاستثناءات', overridesExpireHint: 'فارغ = دون تاريخ نهاية.', overrides: 'الاستثناءات', searchHint: 'الاسم أو العنوان', business: 'المؤسسة', dates: 'حتى',
    cancelling: 'يُلغى في نهاية الفترة', trialUntil: 'تجريبي حتى {{date}}', until: 'حتى {{date}}', overridesUntil: 'حتى {{date}}',
  },
  ent: {
    key: 'الصلاحية', plan: 'الباقة', value: 'القيمة', override: 'استثناء', unlimited: 'غير محدود', customers_limit: 'العملاء', seats_limit: 'المستخدمون', branches_limit: 'الفروع', services_limit: 'الخدمات',
    earning_models: 'قواعد النقاط', custom_branding: 'ألوان مخصصة', apple_wallet: 'Apple Wallet', google_wallet: 'Google Wallet', analytics_advanced: 'إحصاءات متقدمة', notifications: 'الإشعارات', export: 'تصدير العملاء',
  },
  models: { per_visit: 'لكل زيارة', per_service: 'لكل خدمة', per_amount: 'حسب المبلغ' },
  plans: {
    edit: 'تعديل {{name}}', new: 'باقة جديدة', code: 'الرمز', codeHint: 'أحرف لاتينية صغيرة وأرقام و _ ؛ لا يمكن تغييره.', name: 'الاسم', monthly: 'السعر الشهري دون ضرائب', annual: 'السعر السنوي دون ضرائب', priceHint: 'بالدينار، مثل 59.000؛ فارغ = غير معروض.',
    trialDays: 'أيام التجربة', active: 'نشطة', retired: 'متوقفة', public: 'معروضة عند التسجيل', entitlements: 'الصلاحيات', priceConfirmTitle: 'تغيير السعر',
    priceConfirm: 'السعر {{from}} ← {{to}}. يُطبَّق السعر الجديد على الاشتراكات الجديدة وعلى التجديدات بعد الإشعار؛ {{count}} اشتراك(ات) جارية. سيُطلب تأكيد الهوية.',
    note: 'الأسعار والحدود بيانات (DEC-11)؛ الباقات نفسها لكل الأنشطة.', live: 'الاشتراكات', hidden: 'مخفية',
  },
  payments: {
    amount: 'المبلغ (د.ت)', method: 'الوسيلة', reference: 'المرجع', referenceHint: 'مرجع التحويل أو الوصل أو الشيك.', receivedAt: 'تاريخ الاستلام',
    tabs: { to_confirm: 'للتأكيد', needs_review: 'للتحقق', pending: 'قيد المعالجة', failed: 'فاشلة', succeeded: 'مستلمة', refunds: 'استرجاعات', events: 'إشعارات البوابة' },
    manual: {
      open: 'تسجيل دفعة', title: 'دفعة يدوية', invoice: 'رقم الفاتورة', invoiceHint: 'مثل INV-2027-000042 (مرجع التحويل).', notFound: 'لم يُعثر على فاتورة.',
      due: 'المبلغ المتبقي {{amount}}', mismatch: 'المبلغ يختلف عن المتبقي: ستوضع الدفعة للتحقق دون تفعيل الحساب.', submit: 'تسجيل الدفعة',
      result: { activated: 'سُجّلت الدفعة: الفاتورة مدفوعة والحساب نشط.', needs_review: 'سُجّلت الدفعة لكنها تحتاج تحققًا (المبلغ أو الفاتورة).', already_settled: 'مسدّدة مسبقًا.', not_found: 'الدفعة غير موجودة.' },
    },
    reports: {
      intro: 'تحويلات أبلغت عنها المؤسسات («لقد دفعت»). تحقّق منها في كشف الحساب البنكي ثم أكّد أو ارفض.',
      empty: 'لا توجد تحويلات للتأكيد.', due: 'المبلغ المستحق {{amount}}', line: 'تحويل بتاريخ {{date}} · المرجع {{reference}} · أبلغ عنه {{by}} في {{at}}',
      amountDiffers: 'المبلغ المُبلَّغ عنه يختلف عن المبلغ المستحق: صحّحه حسب الكشف قبل التأكيد.', notOpen: 'هذه الفاتورة لم تعد مفتوحة: ارفض الإبلاغ.',
      confirm: 'تأكيد', reject: 'رفض', confirmHint: 'أدخل المبلغ والمرجع والتاريخ الظاهرة في كشف الحساب البنكي.', confirmSubmit: 'تأكيد الدفعة',
      reason: 'السبب', reasonHint: 'يُرسَل إلى المؤسسة (5 أحرف على الأقل).', rejectSubmit: 'رفض الإبلاغ', rejected: 'تم رفض الإبلاغ وإعلام المؤسسة.',
    },
    refund: {
      action: 'استرجاع', title: 'استرجاع — {{number}}', max: 'القابل للاسترجاع: {{amount}}.', note: 'تصدر مذكرة دائنة (سلسلة CN). لا تتغير حالة الحساب ولا بيانات الولاء.',
      confirm: 'استرجاع {{amount}} إلى {{business}} ({{method}})؟', submit: 'استرجاع', done: 'سُجّل الاسترجاع؛ صدرت المذكرة الدائنة {{number}}.', line: 'استُرجع {{amount}} — مذكرة {{number}} — «{{reason}}»',
    },
  },
  method: { gateway: 'عبر الإنترنت', manual_transfer: 'تحويل بنكي', manual_cash: 'نقدًا', manual_cheque: 'شيك', provider: 'عبر البوابة' },
  paymentStatus: { pending: 'قيد المعالجة', succeeded: 'مستلمة', failed: 'فاشلة', needs_review: 'للتحقق', refunded: 'مسترجعة', partially_refunded: 'مسترجعة جزئيًا' },
  invoiceStatus: { draft: 'مسودة', issued: 'مستحقة', paid: 'مدفوعة', void: 'ملغاة', uncollectible: 'غير قابلة للتحصيل' },
  events: { verification: 'التحقق', status: { pending: 'في الانتظار', verified: 'مؤكدة', rejected: 'مرفوضة', unmatched: 'دون تطابق' }, queued: 'طُلبت إعادة المعالجة.', attempts: 'المحاولات: {{count}}', reprocess: 'إعادة المعالجة' },
  invoices: {
    issued: 'صدرت في {{date}}', specimen: 'نموذج', corrects: 'تصحّح {{number}}', void: 'إلغاء الفاتورة', creditNote: 'إصدار مذكرة دائنة', line: 'البيان', qty: 'الكمية', unit: 'السعر دون ضرائب', vat: 'الأداء على القيمة المضافة', lineTotal: 'المجموع بالضرائب',
    subtotal: 'المجموع دون ضرائب', stamp: 'الطابع الجبائي', total: 'المجموع بالضرائب', paid: 'المدفوع', credited: 'المذكرات الدائنة', creditNotes: 'المذكرات الدائنة', voidTitle: 'إلغاء {{number}}', creditTitle: 'مذكرة دائنة على {{number}}',
    voidBody: 'تحتفظ الفاتورة برقمها وتبقى ظاهرة مع السبب. تفشل المدفوعات الجارية عبر الإنترنت.', creditBody: 'دون حركة أموال (استعمل «استرجاع» للاسترجاع). الحد الأقصى: {{max}}.',
    searchHint: 'الرقم أو المؤسسة', type: 'النوع', typeInvoice: 'فاتورة', typeCredit: 'مذكرة دائنة', number: 'الرقم', date: 'التاريخ',
  },
};

/** Deep merge of the Phase 10 and 11 strings (shared namespaces such as `nav` get extra keys). */
function merge<A extends object, B extends object>(a: A, b: B): A & B {
  const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
  for (const [k, v] of Object.entries(b)) {
    const cur = out[k];
    out[k] = cur && typeof cur === 'object' && v && typeof v === 'object' ? merge(cur as object, v as object) : v;
  }
  return out as A & B;
}

export const resources = {
  fr: { translation: merge(merge(fr, p10.fr), p11.fr) },
  ar: { translation: merge(merge(ar, p10.ar), p11.ar) },
  en: { translation: merge(merge(en, p10.en), p11.en) },
} as const;

export const initI18n = () => setupI18n(resources);
