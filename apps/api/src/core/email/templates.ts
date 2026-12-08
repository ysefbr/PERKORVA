import { formatMillimes } from '@lp/contracts';

/**
 * Email templates in code, per locale (plan §16). Generic wording for every category: business-specific
 * words (name, reward text, unit labels) arrive as parameters. Text and HTML parts carry the same
 * content; HTML escapes every parameter. Customer messages always end with how to stop them (§16 opt-out).
 */
export type Locale = 'fr' | 'ar' | 'en';
export type TemplateKey =
  | 'email_verify'
  | 'password_reset'
  | 'invitation'
  | 'billing_invoice_issued'
  | 'billing_payment_received'
  | 'billing_payment_failed'
  | 'billing_trial_ending'
  | 'billing_past_due'
  | 'billing_payment_report_rejected'
  | 'reward_unlocked'
  | 'reward_expiring'
  | 'review_digest'
  | 'contact_request';

export interface Rendered {
  subject: string;
  text: string;
  html: string;
}

type Copy = { subject: string; lines: string[]; action?: string };
type Strings = Record<TemplateKey, Copy> & { footerCustomer: string; footerStaff: string; footerPrivacy: string };

const fr: Strings = {
  email_verify: { subject: 'Confirmez votre adresse e-mail', lines: ['Bienvenue ! Confirmez votre adresse e-mail pour activer votre compte.', 'Ce lien expire dans 24 heures.'], action: 'Confirmer mon adresse' },
  password_reset: { subject: 'Réinitialiser votre mot de passe', lines: ['Vous avez demandé un nouveau mot de passe.', 'Si ce n’est pas vous, ignorez ce message : votre mot de passe ne change pas.'], action: 'Choisir un nouveau mot de passe' },
  invitation: { subject: 'Invitation à rejoindre {business}', lines: ['Vous êtes invité(e) à rejoindre l’équipe de {business}.'], action: 'Accepter l’invitation' },
  billing_invoice_issued: { subject: 'Facture {invoiceNumber} — {business}', lines: ['Votre facture {invoiceNumber} d’un montant de {total} est disponible.'], action: 'Voir la facture' },
  billing_payment_received: { subject: 'Paiement reçu — {business}', lines: ['Merci ! Nous avons bien reçu votre paiement pour la facture {invoiceNumber}.'], action: 'Voir mon abonnement' },
  billing_payment_failed: { subject: 'Échec du paiement — {business}', lines: ['Le paiement n’a pas abouti. Votre accès reste ouvert pendant la période de grâce.'], action: 'Régler maintenant' },
  billing_trial_ending: { subject: 'Votre essai se termine bientôt — {business}', lines: ['Votre période d’essai se termine bientôt. Choisissez une offre pour continuer sans interruption.'], action: 'Choisir une offre' },
  billing_past_due: { subject: 'Paiement en retard — {business}', lines: ['Un paiement est en retard. Réglez-le pour éviter la suspension du compte.'], action: 'Régler maintenant' },
  billing_payment_report_rejected: { subject: 'Virement non confirmé — {business}', lines: ['Nous n’avons pas pu confirmer le virement signalé pour la facture {invoiceNumber}.', 'Motif : {reason}', 'Vérifiez la référence et le montant, puis signalez-le à nouveau.'], action: 'Voir la facturation' },
  reward_unlocked: { subject: '{business} : votre récompense est prête !', lines: ['Bonjour {firstName},', 'Bonne nouvelle : vous avez gagné « {reward} ».', 'Montrez votre code QR au comptoir pour en profiter{until}.'], action: 'Ouvrir ma carte' },
  reward_expiring: { subject: '{business} : votre récompense expire bientôt', lines: ['Bonjour {firstName},', 'Votre récompense « {reward} » expire le {date}.', 'Montrez votre code QR au comptoir pour en profiter avant cette date.'], action: 'Ouvrir ma carte' },
  review_digest: { subject: '{business} : {count} passage(s) à vérifier', lines: ['{count} passage(s) attendent une vérification, dont {old} depuis plus de 7 jours.', 'Acceptez-les ou annulez-les depuis la liste « À vérifier ».'], action: 'Voir les passages à vérifier' },
  footerCustomer: 'Vous recevez ce message car vous avez accepté les messages de {business}. Pour ne plus les recevoir, ouvrez votre carte, rubrique « Infos », puis désactivez « Offres et nouvelles ».',
  contact_request: { subject: 'Demande de contact — {businessName}', lines: ['Nom : {name}', 'Entreprise : {businessName}', 'Activité : {category}', 'Téléphone : {phone}', 'E-mail : {email}', 'Langue : {locale}', 'Message :', '{message}'] },
  footerStaff: 'Message automatique — merci de ne pas répondre.',
  footerPrivacy: 'Confidentialité : {privacyUrl}',
};

const ar: Strings = {
  email_verify: { subject: 'أكّد عنوان بريدك الإلكتروني', lines: ['مرحبًا! أكّد عنوان بريدك الإلكتروني لتفعيل حسابك.', 'تنتهي صلاحية هذا الرابط بعد 24 ساعة.'], action: 'تأكيد العنوان' },
  password_reset: { subject: 'إعادة تعيين كلمة المرور', lines: ['طلبت كلمة مرور جديدة.', 'إن لم تكن أنت، تجاهل هذه الرسالة: لن تتغيّر كلمة مرورك.'], action: 'اختيار كلمة مرور جديدة' },
  invitation: { subject: 'دعوة للانضمام إلى {business}', lines: ['أنت مدعوّ للانضمام إلى فريق {business}.'], action: 'قبول الدعوة' },
  billing_invoice_issued: { subject: 'الفاتورة {invoiceNumber} — {business}', lines: ['فاتورتك {invoiceNumber} بمبلغ {total} متاحة.'], action: 'عرض الفاتورة' },
  billing_payment_received: { subject: 'تمّ استلام الدفع — {business}', lines: ['شكرًا! استلمنا دفعتك للفاتورة {invoiceNumber}.'], action: 'عرض اشتراكي' },
  billing_payment_failed: { subject: 'فشل الدفع — {business}', lines: ['لم تتمّ عملية الدفع. يبقى حسابك مفتوحًا خلال فترة السماح.'], action: 'الدفع الآن' },
  billing_trial_ending: { subject: 'فترتك التجريبية تنتهي قريبًا — {business}', lines: ['تنتهي فترتك التجريبية قريبًا. اختر باقة للمواصلة دون انقطاع.'], action: 'اختيار باقة' },
  billing_past_due: { subject: 'دفعة متأخرة — {business}', lines: ['هناك دفعة متأخرة. سدّدها لتجنّب تعليق الحساب.'], action: 'الدفع الآن' },
  billing_payment_report_rejected: { subject: 'لم يتم تأكيد التحويل — {business}', lines: ['لم نتمكّن من تأكيد التحويل المُبلَّغ عنه للفاتورة {invoiceNumber}.', 'السبب: {reason}', 'تحقّق من المرجع والمبلغ ثم أبلغ عنه مجددًا.'], action: 'عرض الفوترة' },
  reward_unlocked: { subject: '{business}: مكافأتك جاهزة!', lines: ['مرحبًا {firstName}،', 'خبر سار: لقد ربحت «{reward}».', 'اعرض رمز QR عند الشبّاك للاستفادة منها{until}.'], action: 'فتح بطاقتي' },
  reward_expiring: { subject: '{business}: مكافأتك تنتهي قريبًا', lines: ['مرحبًا {firstName}،', 'تنتهي صلاحية مكافأتك «{reward}» في {date}.', 'اعرض رمز QR عند الشبّاك للاستفادة منها قبل هذا التاريخ.'], action: 'فتح بطاقتي' },
  review_digest: { subject: '{business}: {count} زيارة تحتاج إلى مراجعة', lines: ['{count} زيارة تنتظر المراجعة، منها {old} منذ أكثر من 7 أيام.', 'اقبلها أو ألغِها من قائمة «تحتاج إلى مراجعة».'], action: 'عرض الزيارات' },
  footerCustomer: 'تصلك هذه الرسالة لأنك وافقت على رسائل {business}. لإيقافها، افتح بطاقتك ثم «معلومات» وألغِ «العروض والأخبار».',
  contact_request: { subject: 'طلب تواصل — {businessName}', lines: ['الاسم: {name}', 'النشاط التجاري: {businessName}', 'المجال: {category}', 'الهاتف: {phone}', 'البريد الإلكتروني: {email}', 'اللغة: {locale}', 'الرسالة:', '{message}'] },
  footerStaff: 'رسالة آلية — يُرجى عدم الرد.',
  footerPrivacy: 'الخصوصية: {privacyUrl}',
};

const en: Strings = {
  email_verify: { subject: 'Confirm your email address', lines: ['Welcome! Confirm your email address to activate your account.', 'This link expires in 24 hours.'], action: 'Confirm my address' },
  password_reset: { subject: 'Reset your password', lines: ['You asked for a new password.', 'If this wasn’t you, ignore this message: your password stays the same.'], action: 'Choose a new password' },
  invitation: { subject: 'Invitation to join {business}', lines: ['You are invited to join the {business} team.'], action: 'Accept the invitation' },
  billing_invoice_issued: { subject: 'Invoice {invoiceNumber} — {business}', lines: ['Your invoice {invoiceNumber} for {total} is available.'], action: 'View the invoice' },
  billing_payment_received: { subject: 'Payment received — {business}', lines: ['Thank you! We received your payment for invoice {invoiceNumber}.'], action: 'View my subscription' },
  billing_payment_failed: { subject: 'Payment failed — {business}', lines: ['The payment did not go through. Your access stays open during the grace period.'], action: 'Pay now' },
  billing_trial_ending: { subject: 'Your trial ends soon — {business}', lines: ['Your trial ends soon. Choose a plan to continue without interruption.'], action: 'Choose a plan' },
  billing_past_due: { subject: 'Payment overdue — {business}', lines: ['A payment is overdue. Pay it to avoid the account being suspended.'], action: 'Pay now' },
  billing_payment_report_rejected: { subject: 'Transfer not confirmed — {business}', lines: ['We could not confirm the transfer you reported for invoice {invoiceNumber}.', 'Reason: {reason}', 'Check the reference and amount, then report it again.'], action: 'See billing' },
  reward_unlocked: { subject: '{business}: your reward is ready!', lines: ['Hi {firstName},', 'Good news: you earned “{reward}”.', 'Show your QR code at the counter to use it{until}.'], action: 'Open my card' },
  reward_expiring: { subject: '{business}: your reward expires soon', lines: ['Hi {firstName},', 'Your reward “{reward}” expires on {date}.', 'Show your QR code at the counter to use it before then.'], action: 'Open my card' },
  review_digest: { subject: '{business}: {count} visit(s) to review', lines: ['{count} visit(s) are waiting for review, {old} of them for more than 7 days.', 'Accept or void them from the “Needs review” list.'], action: 'View visits to review' },
  footerCustomer: 'You receive this because you agreed to messages from {business}. To stop them, open your card, go to “Info” and turn off “Offers and news”.',
  contact_request: { subject: 'Contact request — {businessName}', lines: ['Name: {name}', 'Business: {businessName}', 'Category: {category}', 'Phone: {phone}', 'Email: {email}', 'Language: {locale}', 'Message:', '{message}'] },
  footerStaff: 'Automatic message — please do not reply.',
  footerPrivacy: 'Privacy: {privacyUrl}',
};

const COPY: Record<Locale, Strings> = { fr, ar, en };
const CUSTOMER: ReadonlySet<TemplateKey> = new Set(['reward_unlocked', 'reward_expiring']);

/**
 * Public website (P15): when set, every email footer links to its privacy policy at
 * `{site}/{locale}/legal/privacy` (§P15.3 "the emails link to these URLs").
 */
let siteUrl: string | null = null;
export function setLegalSiteUrl(url: string | null): void {
  siteUrl = url ? url.replace(/\/$/, '') : null;
}

const fill = (s: string, p: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => p[k] ?? '');
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Derived parameters: a formatted total from `totalMinor` + `currency`; an optional "until …" phrase. */
function params(locale: Locale, raw: Record<string, string>): Record<string, string> {
  const p = { ...raw };
  if (p.totalMinor && !p.total) p.total = formatMillimes(Number(p.totalMinor), locale, p.currency ?? 'TND');
  if (p.untilDate !== undefined) p.until = p.untilDate ? (locale === 'ar' ? ` قبل ${p.untilDate}` : locale === 'en' ? ` before ${p.untilDate}` : ` avant le ${p.untilDate}`) : '';
  p.until ??= '';
  return p;
}

export function renderEmail(template: TemplateKey, locale: Locale, link: string, raw: Record<string, string> = {}): Rendered {
  const c = COPY[locale];
  const copy = c[template];
  const p = params(locale, raw);
  const subject = fill(copy.subject, p);
  const lines = copy.lines.map((l) => fill(l, p));
  const footer = [fill(CUSTOMER.has(template) ? c.footerCustomer : c.footerStaff, p), ...(siteUrl ? [fill(c.footerPrivacy, { privacyUrl: `${siteUrl}/${locale}/legal/privacy` })] : [])].join(' ');
  const action = copy.action ? fill(copy.action, p) : null;
  const text = [...lines, '', ...(action ? [`${action}: ${link}`, ''] : []), '—', footer].join('\n');
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  const html = [
    `<!doctype html><html lang="${locale}" dir="${dir}"><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#171717">`,
    ...lines.map((l) => `<p>${escape(l)}</p>`),
    action ? `<p><a href="${escape(link)}" style="display:inline-block;padding:10px 16px;background:#0f766e;color:#fff;border-radius:8px;text-decoration:none">${escape(action)}</a></p>` : '',
    `<hr><p style="font-size:12px;color:#525252">${escape(footer)}</p></body></html>`,
  ].join('');
  return { subject, text, html };
}

/** Template keys whose copy exists in every locale (used by tests). */
export const TEMPLATE_KEYS = Object.keys(fr).filter((k) => !k.startsWith('footer')) as TemplateKey[];
export const COPIES = COPY;
