/**
 * Offline card and device list (plan §23.3, DEC-17).
 *  - The last successful GET /public/card per card is kept in Cache Storage under sha256(token).
 *  - The device card list (display data only: business name, colours, icon) lives in localStorage.
 *  - Validity: shown up to 7 days old; 8–30 days shown with the QR HIDDEN; deleted after 30 days.
 *  - A 404/410 answer, or "Remove from this device", deletes both the cache entry and the list item.
 * Never cached: activity and reward history, consent, phone or last name (the card has none).
 */
import type { CardData } from './api.js';

export const DAY = 86_400_000;
export const SHOW_DAYS = 7;
export const KEEP_DAYS = 30;

export type Freshness = 'fresh' | 'stale' | 'qr_hidden' | 'expired';

/** Online data is fresh; cached data ≤ 7 days is stale-but-whole; 8–30 hides the QR; > 30 is gone. */
export function freshness(savedAt: number, now: number, fromNetwork: boolean): Freshness {
  if (fromNetwork) return 'fresh';
  const age = now - savedAt;
  if (age > KEEP_DAYS * DAY) return 'expired';
  if (age > SHOW_DAYS * DAY) return 'qr_hidden';
  return 'stale';
}

export interface DeviceCard {
  hash: string;
  token: string;
  name: string;
  iconKey: string;
  color: string | null;
  savedAt: number;
  opens: number;
}

export interface KeyValue {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export interface CardCache {
  get(hash: string): Promise<{ data: CardData; savedAt: number } | null>;
  put(hash: string, entry: { data: CardData; savedAt: number }): Promise<void>;
  delete(hash: string): Promise<void>;
}

const LIST_KEY = 'lp.cards.v1';

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Cache Storage implementation; keys never contain the token itself. */
export function browserCache(name = 'lp-cards-v1'): CardCache {
  const url = (hash: string) => `/__card-cache/${hash}`;
  return {
    async get(hash) {
      if (typeof caches === 'undefined') return null;
      const res = await (await caches.open(name)).match(url(hash));
      return res ? ((await res.json()) as { data: CardData; savedAt: number }) : null;
    },
    async put(hash, entry) {
      if (typeof caches === 'undefined') return;
      await (await caches.open(name)).put(url(hash), new Response(JSON.stringify(entry), { headers: { 'Content-Type': 'application/json' } }));
    },
    async delete(hash) {
      if (typeof caches === 'undefined') return;
      await (await caches.open(name)).delete(url(hash));
    },
  };
}

export class DeviceStore {
  constructor(
    private readonly kv: KeyValue,
    private readonly cache: CardCache,
    private readonly now: () => number = Date.now,
  ) {}

  list(): DeviceCard[] {
    try {
      const v = JSON.parse(this.kv.getItem(LIST_KEY) ?? '[]') as DeviceCard[];
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }

  private write(cards: DeviceCard[]) {
    this.kv.setItem(LIST_KEY, JSON.stringify(cards));
  }

  /** After a successful online load: refresh the cache entry and the list item; count opens (C-11). */
  async saved(token: string, data: CardData): Promise<DeviceCard> {
    const hash = await sha256(token);
    const savedAt = this.now();
    await this.cache.put(hash, { data, savedAt });
    const cards = this.list();
    const prev = cards.find((c) => c.hash === hash);
    const item: DeviceCard = { hash, token, name: data.business.name, iconKey: data.category.iconKey, color: data.business.colors?.primaryColor ?? null, savedAt, opens: (prev?.opens ?? 0) + 1 };
    this.write([item, ...cards.filter((c) => c.hash !== hash)]);
    return item;
  }

  /** Offline fallback: the cached card if it is still allowed to be shown. Expired entries are purged. */
  async cached(token: string): Promise<{ data: CardData; savedAt: number; freshness: Freshness } | null> {
    const hash = await sha256(token);
    const entry = await this.cache.get(hash);
    if (!entry) return null;
    const f = freshness(entry.savedAt, this.now(), false);
    if (f === 'expired') {
      await this.remove(token);
      return null;
    }
    return { ...entry, freshness: f };
  }

  /** 404/410 or "Remove from this device": both the cache entry and the list item go. */
  async remove(token: string): Promise<void> {
    const hash = await sha256(token);
    await this.cache.delete(hash);
    this.write(this.list().filter((c) => c.hash !== hash));
  }

  /**
   * Start-up sweep: entries older than 30 days disappear from the list and the cache. The list is
   * rewritten synchronously, before the first await, so the first screen never shows an expired card
   * (found by the P13 browser test: the device list rendered before the cache deletions finished).
   */
  async sweep(): Promise<void> {
    const now = this.now();
    const all = this.list();
    const expired = all.filter((c) => now - c.savedAt > KEEP_DAYS * DAY);
    if (!expired.length) return;
    this.write(all.filter((c) => !expired.includes(c)));
    for (const c of expired) await this.cache.delete(c.hash);
  }
}
