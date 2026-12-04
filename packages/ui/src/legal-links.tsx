/**
 * Links to the public website's legal pages (plan §P15.3: "the dashboard, card app and emails link to
 * these URLs"). Rendered only when the site URL is configured (VITE_SITE_URL, after DEC-02).
 */
const LABELS = {
  fr: { privacy: 'Confidentialité', terms: 'Conditions d’utilisation' },
  ar: { privacy: 'الخصوصية', terms: 'شروط الاستخدام' },
  en: { privacy: 'Privacy', terms: 'Terms' },
} as const;

export function LegalLinks({ siteUrl, locale, className = '' }: { siteUrl?: string | undefined; locale: string; className?: string }) {
  if (!siteUrl) return null;
  const l = (locale in LABELS ? locale : 'fr') as keyof typeof LABELS;
  const base = siteUrl.replace(/\/$/, '');
  return (
    <nav aria-label="Legal" className={`flex gap-4 text-xs text-neutral-500 ${className}`}>
      <a href={`${base}/${l}/legal/privacy/`} className="underline" rel="noreferrer" target="_blank">
        {LABELS[l].privacy}
      </a>
      <a href={`${base}/${l}/legal/terms/`} className="underline" rel="noreferrer" target="_blank">
        {LABELS[l].terms}
      </a>
    </nav>
  );
}
