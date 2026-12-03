import { Spinner } from '@lp/ui';
import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { CardProvider } from './card-state.js';
import { Page } from './components.js';
import { CardHome } from './pages/CardHome.js';
import { DeviceList } from './pages/DeviceList.js';
import { match, usePath } from './router.js';

/**
 * Customer card PWA (plan §23). The card home and the device list are in the initial bundle; the
 * other pages load on demand (§23.4: initial JS ≤ 90 KB gzip).
 */
const Rewards = lazy(() => import('./pages/Subpages.js').then((m) => ({ default: m.Rewards })));
const History = lazy(() => import('./pages/Subpages.js').then((m) => ({ default: m.History })));
const Info = lazy(() => import('./pages/Subpages.js').then((m) => ({ default: m.Info })));
const Join = lazy(() => import('./pages/Join.js').then((m) => ({ default: m.Join })));
const LostCard = lazy(() => import('./pages/Join.js').then((m) => ({ default: m.LostCard })));

const TOKEN = /^ct1_[A-Za-z0-9_-]{43}$/;

function Loading() {
  const { t } = useTranslation();
  return (
    <Page>
      <Spinner label={t('common.loading')} />
    </Page>
  );
}

export function App() {
  const path = usePath();
  const { t } = useTranslation();
  let m: Record<string, string> | null;

  if (path === '/' || path === '') return <DeviceList />;
  if ((m = match('/j/:slug', path))) {
    return (
      <Suspense fallback={<Loading />}>
        <Join slug={m.slug!} />
      </Suspense>
    );
  }
  if (match('/help/lost-card', path)) {
    return (
      <Suspense fallback={<Loading />}>
        <LostCard />
      </Suspense>
    );
  }

  const card = match('/c/:token', path) ?? match('/c/:token/:section', path);
  if (card && TOKEN.test(card.token!)) {
    const section = card.section;
    const page = !section ? <CardHome /> : section === 'rewards' ? <Rewards /> : section === 'history' ? <History /> : section === 'info' ? <Info /> : null;
    if (page) {
      return (
        <CardProvider key={card.token} token={card.token!}>
          <Suspense fallback={<Loading />}>{page}</Suspense>
        </CardProvider>
      );
    }
  }
  return (
    <Page>
      <p role={card ? 'alert' : undefined}>{card ? t('errors.CARD_TOKEN_MALFORMED') : t('app.hint')}</p>
    </Page>
  );
}
