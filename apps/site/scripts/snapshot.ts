import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Category, Plan, Snapshot } from '../src/snapshot/types.js';

/**
 * Takes the plan and category snapshot the pages are built from (plan §P15.2): server to server from
 * SITE_API_URL. Without it (local builds, CI without an API) the committed fixture is used, which a
 * production build refuses, so prices on the live site always come from GET /plans.
 */
const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'src', 'snapshot', 'snapshot.json');
const api = process.env.SITE_API_URL?.replace(/\/$/, '');

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${api}${path}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`snapshot: ${path} → ${res.status}`);
  return (await res.json()) as T;
}

let snapshot: Snapshot;
if (api) {
  const plans = (await get<{ items: Plan[] }>('/api/v1/plans')).items;
  const categories = {} as Snapshot['categories'];
  for (const l of ['fr', 'ar', 'en'] as const) {
    categories[l] = (await get<{ items: Category[] }>(`/api/v1/categories?locale=${l}`)).items.map(({ code, name, description, iconKey }) => ({ code, name, description, iconKey }));
  }
  snapshot = { source: 'api', takenAt: new Date().toISOString(), plans, categories };
} else {
  if (process.env.VITE_APP_ENV === 'production') {
    console.error('snapshot: SITE_API_URL is required for a production build');
    process.exit(2);
  }
  snapshot = { ...(JSON.parse(readFileSync(join(here, 'fixture-snapshot.json'), 'utf8')) as Snapshot), source: 'fixture', takenAt: new Date().toISOString() };
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot, null, 2) + '\n');
console.log(`snapshot (${snapshot.source}): ${snapshot.plans.length} plans, ${snapshot.categories.fr.length} categories`);
