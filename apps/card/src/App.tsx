import { CategoryIcon, LanguageSwitcher, Spinner } from '@lp/ui';
import { QRCode } from '@lp/ui/qr';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Customer card (plan §23, minimal P5 version for field tests): business, first name, member code
 * and the QR to show at the counter. Progress and rewards arrive with the loyalty engine (P6),
 * wallet buttons with P7. The card-link token in the path is the only credential; requests never
 * carry cookies.
 */
const API = (import.meta.env.VITE_API_URL as string | undefined) ?? '';
const TOKEN_PATH = /^\/c\/(ct1_[A-Za-z0-9_-]{43})\/?$/;

interface CardData {
  business: {
    name: string;
    colors: { primaryColor?: string; foregroundColor?: string; labelColor?: string } | null;
    address: { line1?: string; city?: string } | null;
    phone: string | null;
  };
  customer: { firstName: string; memberCode: string };
  category: { iconKey: string };
  program: { status: string };
  qrValue: string | null;
}

type State = { kind: 'loading' } | { kind: 'ok'; card: CardData } | { kind: 'error'; code: string };

async function fetchCard(token: string): Promise<State> {
  try {
    const res = await fetch(`${API}/api/v1/public/card`, {
      headers: { Accept: 'application/json', Authorization: `Card ${token}` },
      credentials: 'omit',
      cache: 'no-store',
    });
    const body = (await res.json().catch(() => ({}))) as { code?: string };
    if (!res.ok) return { kind: 'error', code: body.code ?? 'GENERIC' };
    return { kind: 'ok', card: body as CardData };
  } catch {
    return { kind: 'error', code: 'NETWORK_ERROR' };
  }
}

function CardView({ card }: { card: CardData }) {
  const { t } = useTranslation();
  const colors = card.business.colors;
  const style = colors?.primaryColor ? { backgroundColor: colors.primaryColor, color: colors.foregroundColor ?? '#fff' } : undefined;
  const ended = card.program.status === 'ended';
  const address = [card.business.address?.line1, card.business.address?.city].filter(Boolean).join(', ');
  return (
    <div className="flex flex-col gap-4">
      <section style={style} className={`flex flex-col gap-4 rounded-2xl p-5 shadow-sm ${style ? '' : 'bg-brand-600 text-white'}`}>
        <div className="flex items-center gap-3">
          <CategoryIcon iconKey={card.category.iconKey} className="size-8" />
          <h1 className="text-xl font-semibold">{card.business.name}</h1>
        </div>
        <p className="text-lg">{t('card.hello', { name: card.customer.firstName })}</p>
        {ended ? (
          <p className="rounded-lg bg-white/15 p-3">{t('errors.PROGRAM_ENDED')}</p>
        ) : card.qrValue ? (
          <div className="mx-auto w-full max-w-[280px] rounded-xl bg-white p-3">
            <QRCode value={card.qrValue} label={t('card.qrLabel')} className="w-full" />
          </div>
        ) : null}
        <p className="text-center text-sm opacity-90">
          {t('card.memberCode')} <span className="font-mono text-base font-semibold tracking-widest">{card.customer.memberCode}</span>
        </p>
      </section>
      {!ended && card.qrValue ? <p className="text-center">{t('card.show')}</p> : null}
      {address || card.business.phone ? (
        <section className="flex flex-col gap-1 text-sm text-neutral-600 dark:text-neutral-400">
          {address ? <p>{address}</p> : null}
          {card.business.phone ? (
            <p>
              <a className="underline" href={`tel:${card.business.phone}`} dir="ltr">
                {card.business.phone}
              </a>
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

export function App() {
  const { t } = useTranslation();
  const token = TOKEN_PATH.exec(window.location.pathname)?.[1] ?? null;
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    if (!token) return;
    let active = true;
    const load = () => void fetchCard(token).then((s) => active && setState(s));
    load();
    // Refresh when the customer comes back to the page (the QR may have been replaced).
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [token]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col gap-6 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-neutral-500">{t('app.title')}</p>
        <LanguageSwitcher />
      </header>
      {!token ? (
        <p>{t('app.hint')}</p>
      ) : state.kind === 'loading' ? (
        <Spinner label={t('common.loading')} />
      ) : state.kind === 'error' ? (
        <div role="alert" className="rounded-lg border-s-4 border-danger-600 bg-danger-600/10 p-4">
          {t(`errors.${state.code}`, { defaultValue: t('errors.GENERIC') })}
        </div>
      ) : (
        <CardView card={state.card} />
      )}
    </main>
  );
}
