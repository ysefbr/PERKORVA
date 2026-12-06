import { Spinner } from '@lp/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCard } from '../card-state.js';
import { BusinessHeader, CardError, Freshness, Page } from '../components.js';
import { fetchHistory, fetchRewards, isGone, putConsent, resolveApiUrl, type HistoryItem, type RewardItem } from '../lib/api.js';
import { device } from '../lib/device.js';
import { formatAmount, rulesText } from '../lib/text.js';

/**
 * Card subpages, loaded on demand (§23.4). History and reward history are online-only: they are
 * never cached on the device (§23.3).
 */
const date = (iso: string | null, locale: string) => (iso ? new Date(iso).toLocaleDateString(locale) : '');

function useCursorList<T>(load: (cursor: string | null) => Promise<{ items: T[]; nextCursor: string | null }>) {
  const c = useCard();
  const [items, setItems] = useState<T[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'offline' | 'gone'>('loading');
  const more = async (from: string | null) => {
    try {
      const r = await load(from);
      setItems((x) => (from ? [...x, ...r.items] : r.items));
      setCursor(r.nextCursor);
      setState('ready');
    } catch (e) {
      if (isGone(e)) {
        await device.remove(c.token);
        setState('gone');
      } else setState('offline');
    }
  };
  useEffect(() => {
    void more(null);
  }, [c.token]);
  return { items, cursor, state, more };
}

/** C-03 Rewards (`/c/:token/rewards`). */
export function Rewards() {
  const { t, i18n } = useTranslation();
  const c = useCard();
  const list = useCursorList<RewardItem>((cur) => fetchRewards(c.token, i18n.language, cur));
  const history = list.items.filter((r) => r.status !== 'available');
  return (
    <Page back={`/c/${c.token}`}>
      <h1 className="text-xl font-semibold">{t('nav.rewards')}</h1>
      <Freshness />
      {c.data?.rewards.available.length ? (
        <ul className="flex flex-col gap-2">
          {c.data.rewards.available.map((r) => (
            <li key={r.id} className="rounded-lg border border-success-600 bg-success-600/10 p-3">
              <p className="font-medium">{r.text}</p>
              {r.expiresAt ? <p className="text-sm">{t('card.until', { date: date(r.expiresAt, i18n.language) })}</p> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-neutral-500">{t('rewards.none')}</p>
      )}
      {c.data?.rewards.available.length ? <p className="text-sm">{t('rewards.howTo')}</p> : null}
      <h2 className="font-semibold">{t('rewards.history')}</h2>
      {list.state === 'loading' ? <Spinner label={t('common.loading')} /> : null}
      {list.state === 'offline' ? <p className="text-sm text-neutral-500">{t('common.onlineOnly')}</p> : null}
      {list.state === 'gone' ? <CardError code="CARD_INACTIVE" /> : null}
      {list.state === 'ready' && !history.length ? <p className="text-sm text-neutral-500">—</p> : null}
      <ul className="flex flex-col gap-1 text-sm">
        {history.map((r) => (
          <li key={r.id}>
            {r.text} · {t(`rewards.status.${r.status}`)} · {date(r.redeemedAt ?? r.expiresAt ?? r.issuedAt, i18n.language)}
          </li>
        ))}
      </ul>
      {list.cursor ? (
        <button type="button" className="min-h-12 underline" onClick={() => void list.more(list.cursor)}>
          {t('common.more')}
        </button>
      ) : null}
    </Page>
  );
}

/** C-04 Activity history (`/c/:token/history`). */
export function History() {
  const { t, i18n } = useTranslation();
  const c = useCard();
  const list = useCursorList<HistoryItem>((cur) => fetchHistory(c.token, cur));
  const plural = c.data?.program.rules?.unitLabelPlural ?? '';
  return (
    <Page back={`/c/${c.token}`}>
      <h1 className="text-xl font-semibold">{t('nav.history')}</h1>
      {list.state === 'loading' ? <Spinner label={t('common.loading')} /> : null}
      {list.state === 'offline' ? <p className="text-sm text-neutral-500">{t('common.onlineOnly')}</p> : null}
      {list.state === 'gone' ? <CardError code="CARD_INACTIVE" /> : null}
      {list.state === 'ready' && !list.items.length ? <p className="text-neutral-500">{t('history.empty')}</p> : null}
      <ul className="flex flex-col divide-y divide-neutral-200 dark:divide-neutral-700">
        {list.items.map((h, i) => (
          <li key={i} className="flex items-start justify-between gap-3 py-3">
            <div>
              <p className="font-medium">{h.kind === 'adjustment' ? t('history.adjustment', { business: c.data?.business.name ?? '' }) : h.services.join(', ')}</p>
              <p className="text-sm text-neutral-500">
                {date(h.date, i18n.language)}
                {h.branchName ? ` · ${h.branchName}` : ''}
                {h.amountMinor !== null && h.currency ? ` · ${formatAmount(h.amountMinor, i18n.language, h.currency)}` : ''}
              </p>
            </div>
            <span className={`whitespace-nowrap font-mono ${h.points < 0 ? 'text-danger-600' : ''}`} dir="ltr">
              {h.points > 0 ? `+${h.points}` : h.points} {plural}
            </span>
          </li>
        ))}
      </ul>
      {list.cursor ? (
        <button type="button" className="min-h-12 underline" onClick={() => void list.more(list.cursor)}>
          {t('common.more')}
        </button>
      ) : null}
    </Page>
  );
}

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

/** C-07 Consent: one switch per channel the business uses; the current state with its date. */
function Consent() {
  const { t, i18n } = useTranslation();
  const c = useCard();
  const consent = c.data!.consent;
  const [channels, setChannels] = useState<string[]>(consent.channels);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const save = async (next: string[]) => {
    setChannels(next);
    setState('saving');
    try {
      await putConsent(c.token, next.length > 0, next);
      setState('saved');
      c.reload();
    } catch {
      setState('error');
    }
  };
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-semibold">{t('consent.title')}</h2>
      <p className="text-sm text-neutral-500">{consent.granted && consent.at ? t('consent.since', { date: date(consent.at, i18n.language) }) : t('consent.off')}</p>
      {consent.availableChannels.map((ch) => (
        <label key={ch} className="flex min-h-12 items-center justify-between gap-3">
          <span>{t(`consent.channels.${ch}`)}</span>
          <input
            type="checkbox"
            role="switch"
            className="size-6 accent-brand-600"
            checked={channels.includes(ch)}
            disabled={state === 'saving'}
            onChange={(e) => void save(e.target.checked ? [...channels, ch] : channels.filter((x) => x !== ch))}
          />
        </label>
      ))}
      {state === 'saved' ? <p role="status" className="text-sm">{t('consent.saved')}</p> : null}
      {state === 'error' ? <p role="alert" className="text-sm text-danger-600">{t('common.onlineOnly')}</p> : null}
    </section>
  );
}

/** C-05 Business information (`/c/:token/info`) with the rules in plain words and consent (C-07). */
export function Info() {
  const { t, i18n } = useTranslation();
  const c = useCard();
  if (!c.data) return <Page back={`/c/${c.token}`}>{c.error ? <CardError code={c.error} /> : <Spinner label={t('common.loading')} />}</Page>;
  const b = c.data.business;
  const rules = rulesText(t, i18n.language, c.data);
  return (
    <Page back={`/c/${c.token}`}>
      <BusinessHeader name={b.name} iconKey={c.data.category.iconKey} colors={b.colors} categoryName={b.categoryName} logoUrl={resolveApiUrl(b.logoUrl)} />
      {rules.length ? (
        <section className="flex flex-col gap-1">
          <h2 className="font-semibold">{t('info.rules')}</h2>
          {rules.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </section>
      ) : null}
      {b.phone ? (
        <p>
          <a className="underline" href={`tel:${b.phone}`} dir="ltr">
            {b.phone}
          </a>
        </p>
      ) : null}
      {b.locations.map((l) => (
        <section key={l.name} className="flex flex-col gap-1">
          <h2 className="font-semibold">{l.name}</h2>
          {l.address ? <p>{[l.address.line1, l.address.city].filter(Boolean).join(', ')}</p> : null}
          {l.latitude !== null && l.longitude !== null ? (
            <a className="underline" href={`https://www.openstreetmap.org/?mlat=${l.latitude}&mlon=${l.longitude}#map=17/${l.latitude}/${l.longitude}`} target="_blank" rel="noopener noreferrer">
              {t('info.map')}
            </a>
          ) : null}
          {l.openingHours ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 text-sm">
              {DAYS.map((d) => (
                <div key={d} className="contents">
                  <dt>{t(`days.${d}`)}</dt>
                  <dd dir="ltr" className="text-end">
                    {l.openingHours![d]?.map((h) => `${h.open}–${h.close}`).join(', ') || t('info.closed')}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
        </section>
      ))}
      <Consent />
    </Page>
  );
}
