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
  themeId?: string | null;
  foregroundColor?: string | null;
  labelColor?: string | null;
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

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256Fallback(bytes: Uint8Array): string {
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  const len = bytes.length;
  const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[len] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 4, len * 8, false);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Int32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getInt32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i]! + w[i]!) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

export async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  // crypto.subtle is unavailable on plain HTTP LAN origins (non-secure contexts).
  if (!globalThis.crypto?.subtle) return sha256Fallback(bytes);
  const buf = await crypto.subtle.digest('SHA-256', bytes);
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
    const item: DeviceCard = {
      hash,
      token,
      name: data.business.name,
      iconKey: data.category.iconKey,
      color: data.business.colors?.primaryColor ?? null,
      themeId: data.business.colors?.themeId ?? null,
      foregroundColor: data.business.colors?.foregroundColor ?? null,
      labelColor: data.business.colors?.labelColor ?? null,
      savedAt,
      opens: (prev?.opens ?? 0) + 1,
    };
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
