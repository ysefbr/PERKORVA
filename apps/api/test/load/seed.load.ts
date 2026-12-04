import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { deriveQrToken, hashToken, newCardLinkToken, tokenHint } from '../../src/core/crypto/tokens.js';
import { uuidv7 } from '../../src/core/ids.js';
import { TEST_DB } from '../db/env.js';
import { call, CSRF_KEY_B64, tenantApp, TOKEN_KEYS, type TestApp } from '../db/helpers.js';
import { loyaltyBusiness, perAmount, perVisit, setPerAmountFlag, type Biz } from '../db/loyalty-helpers.js';

/**
 * k6 load fixture (plan §26.10 "Performance", §28 P13). Recreates the LOAD database (TEST_DATABASE_*
 * point at it, see docs/runbooks/load-test.md), creates LOAD_TENANTS businesses through the API in six
 * categories and the three earning models, bulk-inserts their customers with card and QR credentials,
 * and writes `.data/load/fixtures.json` (sessions, branch, services and a customer sample per tenant)
 * for `load/k6/mixed.js`. Fixture only: the bulk insert runs as the superuser with triggers off.
 */
const TENANTS = Number(process.env.LOAD_TENANTS ?? 100);
const CUSTOMERS_MAX = Number(process.env.LOAD_CUSTOMERS_MAX ?? 1000);
const SAMPLE = Number(process.env.LOAD_SAMPLE_PER_TENANT ?? 50);
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '.data', 'load', 'fixtures.json');
const SUPER = TEST_DB.admin.replace(/\/[^/]+$/, `/${TEST_DB.name}`);

type Model = 'per_visit' | 'per_service' | 'per_amount';
const MIX: { category: string; model: Model }[] = [
  { category: 'barbershop', model: 'per_visit' },
  { category: 'hair_beauty_salon', model: 'per_visit' },
  { category: 'nail_studio', model: 'per_service' },
  { category: 'spa_wellness', model: 'per_amount' },
  { category: 'car_wash_detailing', model: 'per_visit' },
  { category: 'fitness_studio', model: 'per_service' },
];
const SERVICES = [
  { name: 'Standard', priceType: 'fixed' as const, priceMinor: 20000 },
  { name: 'Premium', priceType: 'from' as const, priceMinor: 35000 },
  { name: 'Express', priceType: 'fixed' as const, priceMinor: 12000 },
];

const rulesFor = (model: Model) => (s: Record<string, string>) => {
  if (model === 'per_amount') return perAmount({ requiredPoints: 150 })();
  if (model === 'per_service') {
    const { pointsPerVisit: _drop, ...base } = perVisit({ requiredPoints: 12 })();
    return { ...base, earningModel: 'per_service', allServicesEligible: false, eligibleServices: Object.values(s).map((serviceId, i) => ({ serviceId, points: i + 1 })) };
  }
  return perVisit({ requiredPoints: 8 })();
};

let t: TestApp;
afterAll(() => t?.handle.close());

describe('load fixture', () => {
  it(`creates ${TENANTS} tenants with up to ${CUSTOMERS_MAX} customers each`, async () => {
    t = tenantApp({ poolMax: 6 });
    await setPerAmountFlag(true);
    const su = new pg.Client({ connectionString: SUPER });
    await su.connect();
    // Dedicated superuser fixture connection (closed below; never the app pool): bulk load with triggers off.
    // eslint-disable-next-line no-restricted-syntax
    await su.query('set session_replication_role = replica');
    const tenants: unknown[] = [];
    let totalCustomers = 0;
    const started = Date.now();
    try {
      for (let i = 0; i < TENANTS; i++) {
        const { category, model } = MIX[i % MIX.length]!;
        const b: Biz = await loyaltyBusiness(t, { plan: 'business', category, services: SERVICES, rules: rulesFor(model) });
        const n = Math.max(10, Math.round(CUSTOMERS_MAX * (0.1 + 0.9 * ((i * 7919) % 100) / 100)));
        const sample: { card: string; qr: string }[] = [];
        for (let off = 0; off < n; off += 2000) {
          const size = Math.min(2000, n - off);
          const ids: string[] = [], codes: string[] = [], cred: (string | Buffer | number)[][] = [];
          for (let k = 0; k < size; k++) {
            const id = uuidv7();
            const card = newCardLinkToken();
            const qrId = uuidv7();
            const qr = deriveQrToken(TOKEN_KEYS, qrId);
            ids.push(id);
            codes.push(memberCode(off + k));
            cred.push([uuidv7(), id, 'card_link', hashToken(TOKEN_KEYS, 'card_link', card), tokenHint(card)]);
            cred.push([qrId, id, 'qr', hashToken(TOKEN_KEYS, 'qr', qr), tokenHint(qr)]);
            if (sample.length < SAMPLE) sample.push({ card, qr });
          }
          await su.query(
            `insert into customers (id, tenant_id, member_code, first_name, status, source)
             select u.id, $1, u.code, 'Load ' || u.code, 'active', 'staff' from unnest($2::uuid[], $3::text[]) as u(id, code)`,
            [b.tenantId, ids, codes],
          );
          await su.query(
            `insert into customer_credentials (id, tenant_id, customer_id, kind, token_hash, hash_key_version, derivation_key_version, token_hint)
             select u.id, $1, u.customer_id, u.kind, u.hash, 1, case when u.kind = 'qr' then 1 end, u.hint
             from unnest($2::uuid[], $3::uuid[], $4::text[], $5::bytea[], $6::text[]) as u(id, customer_id, kind, hash, hint)`,
            [b.tenantId, cred.map((c) => c[0]), cred.map((c) => c[1]), cred.map((c) => c[2]), cred.map((c) => c[3]), cred.map((c) => c[4])],
          );
        }
        totalCustomers += n;
        const ping = await call(t.app, 'get', `/api/v1/t/${b.slug}/customers`, b.u);
        expect(ping.status).toBe(200);
        tenants.push({ slug: b.slug, model, category, cookie: b.u.cookie, csrf: b.u.csrf, branchId: b.branchId, serviceIds: Object.values(b.services), customers: sample });
      }
      await su.query('vacuum analyze customers');
      await su.query('vacuum analyze customer_credentials');
    } finally {
      await su.end();
    }
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, JSON.stringify({ origin: 'https://app.test.invalid', csrfKeyB64: CSRF_KEY_B64, tenants }));
    console.log(`load fixture: ${TENANTS} tenants, ${totalCustomers} customers in ${Math.round((Date.now() - started) / 1000)} s → ${OUT}`);
  });
});

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function memberCode(i: number): string {
  let s = '';
  for (let k = 0; k < 8; k++) {
    s = ALPHABET[i % 32] + s;
    i = Math.floor(i / 32);
  }
  return s;
}
