import { LanguageSwitcher } from '@lp/ui';
import { useTranslation } from 'react-i18next';

/** C-10 device card list shell (plan §23.1). Card rendering arrives in Phase 7. */
export function App() {
  const { t } = useTranslation();
  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col gap-6 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold">{t('app.title')}</h1>
        <LanguageSwitcher />
      </header>
      <p>{t('app.hint')}</p>
    </main>
  );
}
