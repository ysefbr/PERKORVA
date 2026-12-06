import { LanguageSwitcher, LegalLinks, PerkorvaLogo, ThemeToggle } from '@lp/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** B-01 layout: centered card (max 420 px) with Perkorva brand lockup and language switch. */
export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  const { t, i18n } = useTranslation();
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10">
      <div className="w-full max-w-[420px] overflow-hidden rounded-2xl border border-charcoal/10 bg-white shadow-sm dark:border-white/10 dark:bg-charcoal-soft">
        <div className="h-1.5 w-full bg-gradient-to-r from-brand-600 via-brand-500 to-accent-cyan" aria-hidden="true" />
        <div className="p-6 sm:p-7">
          <div className="mb-4 flex items-center justify-between gap-2">
            <PerkorvaLogo wordmark={t('app.title')} markClassName="size-7 text-brand-600 dark:text-accent-cyan" accentDot />
          </div>
          <h1 className="mb-6 text-2xl font-semibold tracking-tight">{title}</h1>
          {children}
        </div>
      </div>
      <div className="flex items-center gap-3">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
      <LegalLinks siteUrl={import.meta.env.VITE_SITE_URL as string | undefined} locale={i18n.language} />
    </main>
  );
}

/** Reads `#token=…` from the URL fragment and removes it from history (tokens never reach servers or logs). */
export function takeFragmentToken(): string | null {
  const match = /(?:^#|&)token=([^&]+)/.exec(window.location.hash);
  if (!match) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return decodeURIComponent(match[1]!);
}
