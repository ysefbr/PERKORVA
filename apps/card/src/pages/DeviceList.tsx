import { CategoryIcon, resolveCardTheme } from '@lp/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Page } from '../components.js';
import { device } from '../lib/device.js';
import { Link } from '../router.js';

/** C-10 Device card list (`/`): cards saved on this device, Open and Remove (§23.1). */
export function DeviceList() {
  const { t } = useTranslation();
  const [cards, setCards] = useState(() => device.list());
  return (
    <Page>
      <h1 className="text-xl font-semibold">{t('app.title')}</h1>
      {cards.length === 0 ? <p>{t('app.hint')}</p> : null}
      <ul className="flex flex-col gap-2.5">
        {cards.map((c) => {
          const theme = resolveCardTheme({
            themeId: c.themeId ?? undefined,
            primaryColor: c.color ?? undefined,
            foregroundColor: c.foregroundColor ?? undefined,
            labelColor: c.labelColor ?? undefined,
          });
          const hasBrand = Boolean(c.color || c.themeId);
          return (
            <li
              key={c.hash}
              className={`relative flex items-center justify-between gap-3 overflow-hidden border p-3 shadow-xs transition hover:border-brand-600 ${theme.id === 'arctic-minimal' ? 'rounded-none border-charcoal/30 dark:border-white/30' : 'rounded-2xl border-charcoal/10 dark:border-white/12'} bg-white dark:bg-charcoal-soft`}
            >
              {hasBrand ? (
                <span className="pointer-events-none absolute inset-y-0 start-0 w-1.5" style={{ backgroundColor: theme.labelColor }} aria-hidden="true" />
              ) : null}
              <Link to={`/c/${c.token}`} className="flex min-h-12 flex-1 items-center gap-3 ps-1">
                <span
                  className={`flex size-10 shrink-0 items-center justify-center ${theme.id === 'arctic-minimal' ? 'rounded-none border border-current/20' : 'rounded-xl'}`}
                  style={hasBrand ? { backgroundColor: theme.primaryColor, color: theme.labelColor } : undefined}
                >
                  <CategoryIcon iconKey={c.iconKey} className="size-5" />
                </span>
                <span className="min-w-0 truncate font-semibold">{c.name}</span>
              </Link>
              <button
                type="button"
                className="min-h-12 cursor-pointer px-2 text-sm underline opacity-75 transition hover:opacity-100"
                onClick={() => void device.remove(c.token).then(() => setCards(device.list()))}
              >
                {t('card.removeShort')}
              </button>
            </li>
          );
        })}
      </ul>
      <Link to="/help/lost-card" className="text-sm underline">
        {t('lost.title')}
      </Link>
    </Page>
  );
}
