/* global __ENV -- k6 runtime global (open() is k6's file reader here) */
// k6 load test (plan §26.10 "Performance", §28 P13; runbook docs/runbooks/load-test.md).
//
// Two open-model scenarios against the tenant API, across every seeded tenant (six categories, three
// earning models):
//   visits — a customer shows the card, staff scans it (POST /qr/resolve) and confirms a visit
//            (POST /visits; per-amount tenants send an eligible amount);
//   cards  — customers open their card (GET /public/card with the Card bearer token).
// Targets (staging): POST /visits p95 < 300 ms at 100 visits/s for 15 min; card p95 < 200 ms at
// 300 loads/s; error rate < 0.1 %.
//
//   BASE_URL       API origin (default http://host.docker.internal:3000); BASE_URLS for several replicas
//   FIXTURES       path of fixtures.json written by `npm run load:seed -w @lp/api`
//   VISITS_RATE    visits per second (default 100)     CARD_RATE  card loads per second (default 300)
//   DURATION       e.g. 15m (default)                  VUS_MAX    pre-allocated VUs per scenario (default 200)
import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import exec from 'k6/execution';

// Parsed once and shared read-only by every VU (a per-VU parse costs memory per VU).
const shared = new SharedArray('fixtures', () => {
  const f = JSON.parse(open(__ENV.FIXTURES || '/load/fixtures.json'));
  return [{ origin: f.origin }, ...f.tenants];
});
const ORIGIN = shared[0].origin;
const TENANT_COUNT = shared.length - 1;
const tenant = (i) => shared[1 + (i % TENANT_COUNT)];
// BASE_URLS (comma-separated) spreads requests over several API replicas like a load balancer.
const BASES = (__ENV.BASE_URLS || __ENV.BASE_URL || 'http://host.docker.internal:3000').split(',');
const base = () => BASES[Math.floor(Math.random() * BASES.length)];
const DURATION = __ENV.DURATION || '15m';
const VUS = Number(__ENV.VUS_MAX || 200);

export const options = {
  discardResponseBodies: false,
  scenarios: {
    visits: { executor: 'constant-arrival-rate', exec: 'visit', rate: Number(__ENV.VISITS_RATE || 100), timeUnit: '1s', duration: DURATION, preAllocatedVUs: VUS, maxVUs: VUS * 2 },
    cards: { executor: 'constant-arrival-rate', exec: 'card', rate: Number(__ENV.CARD_RATE || 300), timeUnit: '1s', duration: DURATION, preAllocatedVUs: VUS, maxVUs: VUS * 2 },
  },
  thresholds: {
    'http_req_duration{name:visit}': ['p(95)<300'],
    'http_req_duration{name:card}': ['p(95)<200'],
    'http_req_failed{name:visit}': ['rate<0.001'],
    'http_req_failed{name:card}': ['rate<0.001'],
    'http_req_failed{name:qr_resolve}': ['rate<0.001'],
    checks: ['rate>0.999'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
// Customers arrive from many networks; the API trusts one proxy hop (X-Forwarded-For), as in production.
const ip = () => `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}`;
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => ((c === 'x' ? Math.random() * 16 : (Math.random() * 4) | 8) | 0).toString(16));

function staffHeaders(t) {
  return { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: t.cookie, 'X-CSRF-Token': t.csrf, 'X-Forwarded-For': ip() };
}

export function visit() {
  const t = tenant(exec.scenario.iterationInTest);
  const c = pick(t.customers);
  const scan = http.post(`${base()}/api/v1/t/${t.slug}/qr/resolve`, JSON.stringify({ payload: c.qr }), { headers: staffHeaders(t), tags: { name: 'qr_resolve' } });
  if (!check(scan, { 'qr resolved': (r) => r.status === 200 })) return;
  const customerId = scan.json('customer.id');
  // Per-amount tenants use the fixed-price service so the amount equals the server's suggestion.
  const serviceId = t.model === 'per_amount' ? t.serviceIds[0] : pick(t.serviceIds);
  const body = { customerId, branchId: t.branchId, source: 'qr_scan', lines: [{ serviceId, quantity: 1 }] };
  if (t.model === 'per_amount') body.eligibleAmountMinor = 20000; // the suggested amount of the fixed-price lines
  const res = http.post(`${base()}/api/v1/t/${t.slug}/visits`, JSON.stringify(body), {
    headers: { ...staffHeaders(t), 'Idempotency-Key': `k_${uuid().replace(/-/g, '')}` },
    tags: { name: 'visit' },
  });
  check(res, { 'visit recorded': (r) => r.status === 201 });
}

export function card() {
  const t = tenant(Math.floor(Math.random() * TENANT_COUNT));
  const c = pick(t.customers);
  const res = http.get(`${base()}/api/v1/public/card?locale=fr`, { headers: { Authorization: `Card ${c.card}`, 'X-Forwarded-For': ip() }, tags: { name: 'card' } });
  check(res, { 'card loaded': (r) => r.status === 200 });
}
