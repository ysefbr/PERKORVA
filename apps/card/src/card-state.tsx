import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CardApiError, fetchCard, isGone, type CardData } from './lib/api.js';
import { device } from './lib/device.js';
import type { DeviceCard, Freshness } from './lib/store.js';

/**
 * One card's state for every /c/:token page (plan §23.3): the cached copy first ("Refreshing…"),
 * then the network with a 4-second timeout. 404/410 purge the device copy. Reconnecting, focusing
 * or reopening the page refreshes; a changed QR simply replaces the cached one.
 */
export interface CardState {
  token: string;
  data: CardData | null;
  freshness: Freshness | null;
  savedAt: number | null;
  refreshing: boolean;
  error: string | null;
  item: DeviceCard | null;
  reload: () => void;
  remove: () => Promise<void>;
}

const Ctx = createContext<CardState | null>(null);

export function useCard(): CardState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCard outside CardProvider');
  return c;
}

export function CardProvider({ token, children }: { token: string; children: ReactNode }) {
  const { i18n } = useTranslation();
  const [state, setState] = useState<Omit<CardState, 'reload' | 'remove' | 'token'>>({ data: null, freshness: null, savedAt: null, refreshing: true, error: null, item: null });
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setState((s) => ({ ...s, refreshing: true }));
    try {
      const data = await fetchCard(token, i18n.language);
      const item = await device.saved(token, data);
      setState({ data, freshness: 'fresh', savedAt: Date.now(), refreshing: false, error: null, item });
      applyHomeScreenIdentity(data);
    } catch (e) {
      if (isGone(e)) {
        await device.remove(token);
        setState({ data: null, freshness: null, savedAt: null, refreshing: false, error: (e as CardApiError).code, item: null });
        return;
      }
      const cached = await device.cached(token);
      const code = e instanceof CardApiError ? e.code : 'NETWORK_ERROR';
      setState((s) =>
        cached
          ? { ...s, data: cached.data, freshness: cached.freshness, savedAt: cached.savedAt, refreshing: false, error: null }
          : { ...s, refreshing: false, error: s.data ? null : code },
      );
    } finally {
      inFlight.current = false;
    }
  }, [token, i18n.language]);

  // Cached copy first, then the network.
  useEffect(() => {
    let active = true;
    void device.cached(token).then((c) => {
      if (active && c) setState((s) => (s.data ? s : { ...s, data: c.data, freshness: c.freshness, savedAt: c.savedAt }));
    });
    void load();
    const refresh = () => document.visibilityState === 'visible' && void load();
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [token, load]);

  const value: CardState = {
    token,
    ...state,
    reload: () => void load(),
    remove: () => device.remove(token),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** iOS home-screen title and the tab title follow the business (§23.2). */
function applyHomeScreenIdentity(data: CardData) {
  document.title = data.business.name;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'apple-mobile-web-app-title';
    document.head.appendChild(meta);
  }
  meta.content = data.business.name;
}
