import { LanguageSwitcher, LegalLinks } from '@lp/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** B-01 layout: centered card (max 420 px) with a language switch. */
export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  const { t, i18n } = useTranslation();
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10">
      <div className="w-full max-w-[420px] rounded-xl border border-neutral-200 p-6 shadow-sm dark:border-neutral-700">
        <p className="mb-1 text-sm text-neutral-500">{t('app.title')}</p>
        <h1 className="mb-6 text-2xl font-semibold">{title}</h1>
        {children}
      </div>
      <LanguageSwitcher />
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
