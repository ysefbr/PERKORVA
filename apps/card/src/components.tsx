import { CategoryIcon, LanguageSwitcher, LegalLinks, PerkorvaLogo, ThemeToggle } from '@lp/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useCard } from './card-state.js';
import { resolveApiUrl, type Colors } from './lib/api.js';
import { Link } from './router.js';

/** Page frame: max 480 px, language switch, optional back link. */
export function Page({ children, back }: { children: ReactNode; back?: string }) {
  const { t, i18n } = useTranslation();
  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col gap-5 px-4 py-6">
      <header className="flex items-center justify-between gap-3">
        {back ? (
          <Link to={back} className="inline-flex min-h-12 items-center gap-1 rounded-xl px-2 font-medium underline">
            ← {t('nav.back')}
          </Link>
        ) : (
          <PerkorvaLogo wordmark={t('app.title')} markClassName="size-6 text-brand-600 dark:text-accent-cyan" accentDot />
        )}
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </header>
      {children}
      <LegalLinks siteUrl={import.meta.env.VITE_SITE_URL as string | undefined} locale={i18n.language} className="mt-auto justify-center" />
    </main>
  );
}

/** Business identity (§23): colours and logo only when entitled (the API sends null otherwise), category icon fallback. */
export function BusinessHeader({
  name,
  iconKey,
  colors,
  categoryName,
  logoUrl,
}: {
  name: string;
  iconKey: string;
  colors: Colors | null;
  categoryName?: string | null;
  logoUrl?: string | null;
}) {
  const style = colors?.primaryColor ? { backgroundColor: colors.primaryColor, color: colors.foregroundColor ?? '#fff' } : undefined;
  const accent = colors?.labelColor;
  const resolvedLogo = resolveApiUrl(logoUrl);
  return (
    <div style={style} className={`relative flex items-center gap-3.5 overflow-hidden rounded-2xl p-5 shadow-md ${style ? '' : 'bg-charcoal text-offwhite'}`}>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-1" style={{ backgroundColor: accent ?? '#00F5D4' }} aria-hidden="true" />
      {resolvedLogo ? (
        <img src={resolvedLogo} alt={name} className="size-11 shrink-0 rounded-xl bg-white/10 object-cover" />
      ) : (
        <div
          className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${style ? 'bg-white/10' : 'bg-white/10 text-accent-cyan'}`}
          style={accent ? { color: accent } : undefined}
        >
          <CategoryIcon iconKey={iconKey} className="size-6" />
        </div>
      )}
      <div>
        <h1 className="text-xl font-bold tracking-tight">{name}</h1>
        {categoryName ? (
          <p className="text-xs font-medium uppercase tracking-wider" style={accent ? { color: accent } : { opacity: 0.8 }}>
            {categoryName}
          </p>
        ) : null}
      </div>
    </div>
  );
}

const time = (ms: number, locale: string) => new Date(ms).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });

/** "Refreshing…" over a cached card, or "Offline · last updated …" (§23.3). */
export function Freshness() {
  const { t, i18n } = useTranslation();
  const c = useCard();
  if (c.freshness === 'fresh' || !c.savedAt) return c.refreshing ? <p className="text-sm text-neutral-500">{t('card.refreshing')}</p> : null;
  return (
    <p role="status" className="rounded-lg bg-warning-600/15 px-3 py-2 text-sm">
      {t('card.offline', { time: time(c.savedAt, i18n.language) })}
      {c.freshness === 'qr_hidden' ? ` ${t('card.qrHiddenOld')}` : ''}
    </p>
  );
}

/** Card error states: each explains what happened and what to do (§23.1 C-01 states). */
export function CardError({ code }: { code: string }) {
  const { t } = useTranslation();
  const gone = code === 'CARD_LINK_REPLACED' || code === 'CARD_INACTIVE' || code === 'CARD_NOT_FOUND' || code === 'CARD_TOKEN_MALFORMED';
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-lg border-s-4 border-danger-600 bg-danger-600/10 p-4">
      <p>{t(`errors.${code}`, { defaultValue: t('errors.GENERIC') })}</p>
      {gone ? <p className="text-sm">{t('errors.removedFromDevice')}</p> : null}
      {gone ? (
        <Link to="/help/lost-card" className="underline">
          {t('lost.title')}
        </Link>
      ) : null}
    </div>
  );
}
