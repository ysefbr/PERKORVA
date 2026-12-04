import { describe, expect, it } from 'vitest';
import type { CardData } from '../src/lib/api.js';
import { DAY, DeviceStore, freshness, sha256, type CardCache } from '../src/lib/store.js';

/** §23.3 offline rules: 7-day display, days 8–30 with the QR hidden, deleted after 30; purges. */
const card = (name = 'Atlas Car Care') => ({ business: { name, colors: null }, category: { iconKey: 'car' } }) as unknown as CardData;

function setup(start = Date.UTC(2027, 0, 1)) {
  let now = start;
  const kv = new Map<string, string>();
  const entries = new Map<string, { data: CardData; savedAt: number }>();
  const cache: CardCache = {
    get: async (h) => entries.get(h) ?? null,
    put: async (h, e) => void entries.set(h, e),
    delete: async (h) => void entries.delete(h),
  };
  const store = new DeviceStore({ getItem: (k) => kv.get(k) ?? null, setItem: (k, v) => void kv.set(k, v) }, cache, () => now);
  return { store, entries, kv, advance: (ms: number) => (now += ms) };
}

const TOKEN = `ct1_${'a'.repeat(43)}`;

describe('freshness windows (DEC-17)', () => {
  it.each([
    [0, 'stale'],
    [7 * DAY, 'stale'],
    [7 * DAY + 1, 'qr_hidden'],
    [30 * DAY, 'qr_hidden'],
    [30 * DAY + 1, 'expired'],
  ])('cached %d ms old → %s', (age, expected) => {
    expect(freshness(0, age, false)).toBe(expected);
  });
  it('network data is always fresh', () => {
    expect(freshness(0, 99 * DAY, true)).toBe('fresh');
  });
});

describe('DeviceStore', () => {
  it('keeps the card under sha256(token), never the token, and counts opens for the install prompt', async () => {
    const s = setup();
    await s.store.saved(TOKEN, card());
    const item = await s.store.saved(TOKEN, card());
    expect(item.opens).toBe(2);
    expect([...s.entries.keys()]).toEqual([await sha256(TOKEN)]);
    expect([...s.entries.keys()][0]).not.toContain('ct1_');
    expect(s.store.list().map((c) => c.name)).toEqual(['Atlas Car Care']);
  });

  it('shows the cached card for 7 days, hides the QR until day 30, then deletes it', async () => {
    const s = setup();
    await s.store.saved(TOKEN, card());
    s.advance(6 * DAY);
    expect((await s.store.cached(TOKEN))?.freshness).toBe('stale');
    s.advance(10 * DAY);
    expect((await s.store.cached(TOKEN))?.freshness).toBe('qr_hidden');
    s.advance(15 * DAY);
    expect(await s.store.cached(TOKEN)).toBeNull();
    expect(s.entries.size).toBe(0);
    expect(s.store.list()).toEqual([]);
  });

  it('remove (410 or "Remove from this device") deletes the cache entry and the list item', async () => {
    const s = setup();
    await s.store.saved(TOKEN, card('A'));
    await s.store.saved(`ct1_${'b'.repeat(43)}`, card('B'));
    await s.store.remove(TOKEN);
    expect(s.store.list().map((c) => c.name)).toEqual(['B']);
    expect(await s.store.cached(TOKEN)).toBeNull();
  });

  it('the start-up sweep drops entries older than 30 days', async () => {
    const s = setup();
    await s.store.saved(TOKEN, card('Old'));
    s.advance(20 * DAY);
    await s.store.saved(`ct1_${'c'.repeat(43)}`, card('Recent'));
    s.advance(11 * DAY);
    const done = s.store.sweep();
    // The list is already clean before any await: the first screen must not show the expired card.
    expect(s.store.list().map((c) => c.name)).toEqual(['Recent']);
    await done;
    expect(s.entries.size).toBe(1);
  });
});
