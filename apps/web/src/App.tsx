import { LanguageSwitcher } from '@lp/ui';
import { useTranslation } from 'react-i18next';

export function App() {
  const { t } = useTranslation();
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-6 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{t('app.title')}</h1>
        <LanguageSwitcher />
      </header>
      <p className="text-lg">{t('app.tagline')}</p>
      <p className="rounded-lg border-s-4 border-brand-500 bg-brand-50 p-4 text-neutral-800">{t('app.status')}</p>
    </main>
  );
}
