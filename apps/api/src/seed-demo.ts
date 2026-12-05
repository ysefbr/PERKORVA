/**
 * CLI (development only): create demo accounts to try the platform by hand.
 *   npm run seed:demo        (repo root; the API must be running: npm run dev:api)
 *
 * Creates, if missing:
 *   - a platform super admin (TOTP enrolled) for the admin console
 *   - a business owner with a live barbershop ("demo-barber"), one service and an active loyalty program
 *   - one customer of that business, with a card link
 * The owner and customer go through the real API (same path as a user); the admin uses the bootstrap path.
 * Everything is written to .data/demo-accounts.json (git-ignored), because the card link and TOTP secret
 * cannot be read back from the database later. Re-running skips accounts that already exist.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { sql } from 'kysely';
import { createDb } from './core/db/pool.js';
import { bootstrapPlatformAdmin } from './platform-admin/bootstrap.js';

if ((process.env.APP_ENV ?? 'development') !== 'development') {
  console.error('seed-demo runs only with APP_ENV=development');
  process.exit(2);
}

const OWNER_URL = process.env.DATABASE_URL_OWNER ?? 'postgres://lp_owner:dev_owner_pw@localhost:54329/loyalty';
const API = process.env.SEED_API_URL ?? 'http://localhost:3000';
const ORIGIN = process.env.SEED_APP_ORIGIN ?? 'http://localhost:5173';
const OUT = resolve(import.meta.dirname, '../../../.data/demo-accounts.json');

const PASSWORD = 'Perkorva-Demo-2026!';
const ADMIN_EMAIL = 'admin@demo.perkorva.test';
const OWNER_EMAIL = 'owner@demo.perkorva.test';
const SLUG = 'demo-barber';

type Saved = Record<string, unknown>;
const saved: Saved = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as Saved) : {};

interface Session { cookie: string; csrf: string }

async function call(path: string, init: { method?: string; body?: unknown; s?: Session; idem?: boolean } = {}) {
  const headers: Record<string, string> = { Origin: ORIGIN, 'Content-Type': 'application/json' };
  if (init.s) Object.assign(headers, { Cookie: init.s.cookie, 'X-CSRF-Token': init.s.csrf });
  if (init.idem) headers['Idempotency-Key'] = `k_${crypto.randomUUID().replace(/-/g, '')}`;
  const res = await fetch(`${API}/api/v1${path}`, { method: init.method ?? 'GET', headers, ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}) });
  const text = await res.text();
  if (res.status >= 400) throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status} ${text}`);
  return { res, json: (text ? JSON.parse(text) : {}) as Record<string, unknown> };
}

const save = () => {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(saved, null, 2));
};

const handle = createDb(OWNER_URL, { max: 1, applicationName: 'lp-seed-demo' });
const db = handle.db;
const userExists = async (email: string) =>
  !!(await db.selectFrom('users').select('id').where('email', '=', email).executeTakeFirst());

try {
  // ── Platform admin ──
  if (await userExists(ADMIN_EMAIL)) {
    console.log(`admin exists: ${ADMIN_EMAIL}`);
  } else {
    const key = process.env.MFA_ENCRYPTION_KEY_V1;
    if (!key) throw new Error('MFA_ENCRYPTION_KEY_V1 missing (expected in .env.platform)');
    const r = await bootstrapPlatformAdmin(db, {
      email: ADMIN_EMAIL, fullName: 'Demo Admin', password: PASSWORD, role: 'super_admin',
      mfaKey: Buffer.from(key, 'base64').subarray(0, 32), mfaKeyVersion: 1,
    });
    saved.admin = { url: 'http://localhost:5174', email: ADMIN_EMAIL, password: PASSWORD, totpSecret: r.totpSecret, otpauthUri: r.otpauthUri, recoveryCodes: r.recoveryCodes };
    save();
    console.log(`admin created: ${ADMIN_EMAIL}`);
  }

  // ── Business owner, business and customer ──
  if (await userExists(OWNER_EMAIL)) {
    console.log(`owner exists: ${OWNER_EMAIL}`);
  } else {
    await fetch(`${API}/healthz`).catch(() => {
      throw new Error(`API not reachable at ${API}; start it with: npm run dev:api`);
    });
    await call('/auth/register', { method: 'POST', body: { fullName: 'Demo Owner', email: OWNER_EMAIL, password: PASSWORD, locale: 'en' } });
    // Skip the verification email: mark the address verified directly.
    await db.updateTable('users').set({ email_verified_at: sql<Date>`now()` }).where('email', '=', OWNER_EMAIL).execute();
    const login = await call('/auth/login', { method: 'POST', body: { email: OWNER_EMAIL, password: PASSWORD } });
    const s: Session = { cookie: login.res.headers.get('set-cookie')!.split(';')[0]!, csrf: login.json.csrfToken as string };

    await call('/onboarding/tenants', { method: 'POST', s, body: { name: 'Demo Barber', slug: SLUG, phone: '+21620000001', city: 'Tunis', locale: 'en', categoryCode: 'barbershop' } });
    await call(`/t/${SLUG}/onboarding/start-trial`, { method: 'POST', s, body: { planCode: 'pro' } });
    await call(`/t/${SLUG}/services`, { method: 'POST', s, body: { name: 'Haircut', priceType: 'fixed', priceMinor: 15000 } });
    await call(`/t/${SLUG}/loyalty/program`, {
      method: 'PUT', s,
      body: {
        earningModel: 'per_visit', pointsPerVisit: 1, requiredPoints: 8, unitLabelSingular: 'visit', unitLabelPlural: 'visits',
        allServicesEligible: true, eligibleServices: [], reward: { type: 'custom', name: 'Free haircut' }, rewardValidityDays: 60, minMinutesBetweenVisits: 0,
      },
    });
    await call(`/t/${SLUG}/loyalty/program/activate`, { method: 'POST', s });
    const c = await call(`/t/${SLUG}/customers`, { method: 'POST', s, idem: true, body: { firstName: 'Nour', phone: '+21620000002', marketingConsent: { granted: false } } });

    saved.owner = { url: 'http://localhost:5173', email: OWNER_EMAIL, password: PASSWORD, business: SLUG };
    saved.customer = { name: 'Nour', phone: '+21620000002', cardLinkUrl: c.json.cardLinkUrl, joinUrl: `http://localhost:5175/j/${SLUG}` };
    console.log(`owner, business "${SLUG}" and customer created`);
  }

  save();
  console.log(`\nDetails saved to ${OUT}\n${JSON.stringify(saved, null, 2)}`);
} finally {
  await handle.close();
}
