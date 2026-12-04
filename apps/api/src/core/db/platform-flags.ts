import type { Kysely, Transaction } from 'kysely';
import type { Database } from './schema.js';

/**
 * Boolean platform flags (`platform_settings`, A-13) read on hot paths: every card load reads the two
 * wallet flags, every visit the per-amount flag. Values are cached per process for `ttlMs` (default
 * 30 s), so a change made in admin-api applies everywhere within 30 seconds (P13 load test: one query
 * fewer per request). Tests set the TTL to 0.
 */
let ttlMs = 30_000;
const cache = new Map<string, { value: unknown; at: number }>();

export function setPlatformFlagTtl(ms: number): () => void {
  const previous = ttlMs;
  ttlMs = ms;
  cache.clear();
  return () => {
    ttlMs = previous;
    cache.clear();
  };
}

export async function platformFlag(db: Kysely<Database> | Transaction<Database>, key: string, now = Date.now()): Promise<boolean> {
  const hit = cache.get(key);
  if (hit && now - hit.at < ttlMs) return hit.value === true;
  const row = await db.selectFrom('platform_settings').select('value').where('key', '=', key).executeTakeFirst();
  if (ttlMs > 0) cache.set(key, { value: row?.value, at: now });
  return row?.value === true;
}
