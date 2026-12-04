import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminCall, call, idemKey, platformAdmin, platformApp, tenantApp, uniquePhone, type TestApp } from './helpers.js';
import { addCustomer, loyaltyBusiness, perVisit, visit, type Biz } from './loyalty-helpers.js';
import { listRoutes } from './routes.js';

/**
 * §25 "SQL injection … fuzzing of search and filter params". Generated from the live route registry:
 * every tenant GET route without an id is called with random query parameters (every name the API uses
 * for search, filters, paging, dates and locale) holding random strings, numbers, dates and injection
 * payloads. The API must answer 2xx or a problem+json 4xx — never a 5xx — and never return the other
 * business's data.
 */
let t: TestApp;
let A: Biz;
let B: Biz;
const MARKER = 'Zqxbizb'; // first name of B's customer: must never appear in A's responses
const PREFIX = '/api/v1/t/:slug';

const NAMES = ['q', 'search', 'status', 'filter', 'from', 'to', 'cursor', 'limit', 'branchId', 'customerId', 'staffMemberId', 'flag', 'month', 'granularity', 'locale', 'tab', 'type', 'kind', 'review', 'sort', 'order', 'page', 'action', 'actor', 'period', 'days', 'date'];
const INJECTION = [
  "' or 1=1 --",
  "%' or tenant_id is not null --",
  "'; drop table customers; --",
  `${MARKER}`,
  '\u0000',
  '../../etc/passwd',
  '<script>alert(1)</script>',
  '9'.repeat(400),
  '-1',
  '2026-13-45',
  '1e309',
  '{"$gt":""}',
  '%',
  '_',
  '\\',
  'NaN',
  'null',
  '٣٤٥',
];
const value = fc.oneof(
  fc.constantFrom(...INJECTION),
  fc.string({ maxLength: 60 }),
  fc.string({ maxLength: 30, unit: 'grapheme' }),
  fc.integer().map(String),
  fc.date({ noInvalidDate: true }).map((d) => d.toISOString()),
  fc.uuid(),
);
const query = fc.uniqueArray(fc.tuple(fc.constantFrom(...NAMES), value), { maxLength: 5, selector: ([k]) => k });

beforeAll(async () => {
  t = tenantApp();
  A = await loyaltyBusiness(t, { plan: 'business', rules: perVisit() });
  B = await loyaltyBusiness(t, { plan: 'business', rules: perVisit() });
  const a = await addCustomer(t, A);
  expect((await visit(t, A, a)).status).toBe(201);
  const b = await call(t.app, 'post', `/api/v1/t/${B.slug}/customers`, B.u).set('Idempotency-Key', idemKey()).send({ firstName: MARKER, phone: uniquePhone(), marketingConsent: { granted: false } });
  expect(b.status).toBe(201);
  expect((await visit(t, B, b.body.customer.id)).status).toBe(201);
});
afterAll(() => t.handle.close());

describe('§25 fuzzing of search and filter parameters (generated from the route registry)', () => {
  it('every tenant list/search route answers 2xx or a 4xx problem, never 5xx, never another business’s data', async () => {
    const routes = listRoutes(t.app).filter((r) => r.method === 'GET' && r.path.startsWith(PREFIX) && !/\/:(?!slug)/.test(r.path));
    expect(routes.length).toBeGreaterThan(20);
    const failures: string[] = [];
    let calls = 0;
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...routes), query, async (route, params) => {
        const qs = new URLSearchParams(params).toString();
        const path = `${route.path.replace(PREFIX, `/api/v1/t/${A.slug}`)}${qs ? `?${qs}` : ''}`;
        const res = await call(t.app, 'get', path, A.u);
        calls++;
        const body = typeof res.text === 'string' ? res.text : '';
        if (res.status >= 500) failures.push(`${res.status} GET ${path} ${body.slice(0, 200)}`);
        else if (res.status >= 400 && !String(res.headers['content-type']).includes('application/problem+json')) failures.push(`${res.status} without problem+json: GET ${path}`);
        if (body.includes(MARKER)) failures.push(`other business's data: GET ${path}`);
        return true;
      }),
      { numRuns: process.env.PROPERTY_BUDGET === 'nightly' ? 5_000 : 600 },
    );
    expect(failures.slice(0, 20)).toEqual([]);
    expect(calls).toBeGreaterThanOrEqual(600);
  }, 600_000);
});

describe('§25 fuzzing on the platform API (admin-api)', () => {
  it('every platform list/search route answers 2xx or a 4xx problem, never 5xx', async () => {
    const p = platformApp();
    try {
      const admin = await platformAdmin(p, 'super_admin');
      const routes = listRoutes(p.app).filter((r) => r.method === 'GET' && r.path.startsWith('/api/v1/platform') && !r.path.includes('/auth') && !/\/:/.test(r.path));
      expect(routes.length).toBeGreaterThan(8);
      const failures: string[] = [];
      await fc.assert(
        fc.asyncProperty(fc.constantFrom(...routes), query, async (route, params) => {
          const qs = new URLSearchParams(params).toString();
          const res = await adminCall(p, admin, 'get', `${route.path.replace('/api/v1/platform', '')}${qs ? `?${qs}` : ''}`);
          if (res.status >= 500) failures.push(`${res.status} GET ${route.path}?${qs} ${String(res.text).slice(0, 200)}`);
          return true;
        }),
        { numRuns: process.env.PROPERTY_BUDGET === 'nightly' ? 2_000 : 300 },
      );
      expect(failures.slice(0, 20)).toEqual([]);
    } finally {
      await p.handle.close();
    }
  }, 600_000);
});
