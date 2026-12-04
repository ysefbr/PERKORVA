import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, tenantApp, type TestApp } from '../db/helpers.js';
import { loyaltyBusiness, perVisit, type Biz } from '../db/loyalty-helpers.js';
import { seedIdsFor, seedLargeTenant } from './seed.js';

/**
 * §17 / §28 P12: analytics p95 < 500 ms on a seeded 50,000-customer tenant. The tenant is created through
 * the API; its history (customers, ~275k visits with lines, ledger entries, cycles, rewards, overrides and
 * pending reviews over 400 days) is bulk-inserted as the superuser with triggers off (fixture only).
 * Every endpoint is then called through HTTP (session, tenant resolution, RLS) and timed.
 */
const CUSTOMERS = Number(process.env.PERF_CUSTOMERS ?? 50_000);
const RUNS = 25;
let t: TestApp;
let b: Biz;

beforeAll(async () => {
  t = tenantApp({ poolMax: 6 });
  b = await loyaltyBusiness(t, { plan: 'business', services: [{ name: 'Service', priceType: 'fixed', priceMinor: 20000 }], rules: perVisit() });
  const ids = await seedIdsFor(t, b);
  const started = Date.now();
  const counts = await seedLargeTenant(CUSTOMERS, ids);
  console.log(`seeded ${JSON.stringify(counts)} in ${Math.round((Date.now() - started) / 1000)} s`);
});
afterAll(() => t.handle.close());

const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1]!;

describe('analytics p95 < 500 ms on a 50,000-customer tenant (§17)', () => {
  const year = `from=${new Date(Date.now() - 365 * 86_400_000).toISOString()}&to=${new Date().toISOString()}`;
  const endpoints = [
    '/analytics/overview',
    '/analytics/visits?granularity=day',
    `/analytics/visits?granularity=month&${year}`,
    '/analytics/customers',
    '/analytics/rewards',
    `/analytics/rewards?${year}`,
    '/analytics/staff',
    '/analytics/spend',
    `/analytics/spend?${year}`,
    '/analytics/reviews',
    `/analytics/write-offs?month=${new Date().toISOString().slice(0, 7)}`,
  ];
  it('every endpoint', async () => {
    const results: Record<string, number> = {};
    for (const path of endpoints) {
      const first = await call(t.app, 'get', `/api/v1/t/${b.slug}${path}`, b.u);
      expect(first.status, `${path} ${JSON.stringify(first.body)}`).toBe(200);
      const times: number[] = [];
      for (let i = 0; i < RUNS; i++) {
        const s = performance.now();
        await call(t.app, 'get', `/api/v1/t/${b.slug}${path}`, b.u);
        times.push(performance.now() - s);
      }
      results[path.split('?')[0] + (path.includes('from=') ? ' (365 d)' : path.includes('granularity=day') ? ' (30 d)' : '')] = Math.round(p95(times));
    }
    console.table(results);
    for (const [path, ms] of Object.entries(results)) expect(ms, path).toBeLessThan(500);
  });
});
