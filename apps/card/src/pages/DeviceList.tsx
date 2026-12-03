import { CategoryIcon } from '@lp/ui';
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
      <ul className="flex flex-col gap-2">
        {cards.map((c) => (
          <li key={c.hash} className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 p-3 dark:border-neutral-700">
            <Link to={`/c/${c.token}`} className="flex min-h-12 flex-1 items-center gap-3">
              <span style={c.color ? { color: c.color } : undefined}>
                <CategoryIcon iconKey={c.iconKey} className="size-7" />
              </span>
              <span className="font-medium">{c.name}</span>
            </Link>
            <button
              type="button"
              className="min-h-12 px-2 text-sm underline"
              onClick={() => void device.remove(c.token).then(() => setCards(device.list()))}
            >
              {t('card.removeShort')}
            </button>
          </li>
        ))}
      </ul>
      <Link to="/help/lost-card" className="text-sm underline">
        {t('lost.title')}
      </Link>
    </Page>
  );
}
