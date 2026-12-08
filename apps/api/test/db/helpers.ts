import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { pino } from 'pino';
import request, { type Response } from 'supertest';
import type { Express } from 'express';
import { buildApp } from '../../src/app.js';
import { platformAuthConfig, tenantAuthConfig } from '../../src/core/auth/config.js';
import { createDb, type DbHandle } from '../../src/core/db/pool.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CaptureEmailSender } from '../../src/core/email/email.js';
import { createBoss, pgBossQueue } from '../../src/core/jobs/boss.js';
import { LocalObjectStore } from '../../src/core/storage/object-store.js';
import type { TokenKeys } from '../../src/core/crypto/tokens.js';
import type { KeyRing } from '../../src/core/crypto/key-rings.js';
import { TEST_DB } from './env.js';
import { FakeProvider, type BillingDeps } from '../../src/modules/billing/index.js';
import { setWalletSignalQueue } from '../../src/core/events/wallet-signals.js';
import { setPlatformFlagTtl } from '../../src/core/db/platform-flags.js';

// Tests flip platform flags and expect the next request to see them.
setPlatformFlagTtl(0);
import { FakeWalletProvider, type WalletDeps, type WalletProvider, type WalletProviderId } from '../../src/modules/wallet/index.js';

export const APP_ORIGIN = 'https://app.test.invalid';
export const ADMIN_ORIGIN = 'https://admin.test.invalid';
export const KEY = Buffer.alloc(32, 9);
/** The test CSRF and MFA key as base64 (load-test servers use the same keys as the fixtures). */
export const CSRF_KEY_B64 = KEY.toString('base64');
export const STRONG_PASSWORD = 'correct-horse-battery-42';

const silent = pino({ level: 'silent' });

export interface TestApp {
  app: Express;
  email: CaptureEmailSender;
  handle: DbHandle;
  store: LocalObjectStore;
  /** Billing dependencies bound to this app's database role (jobs run with them in tests). */
  billing: BillingDeps;
  fake: FakeProvider;
  /** Wallet dependencies (fake providers unless a test passes its own). */
  wallet: WalletDeps;
}

export const WALLET_TICKET_KEY = Buffer.alloc(32, 13);
export const APPLE_AUTH_KEY = Buffer.alloc(32, 17);
export const TEST_PASS_TYPE_ID = 'pass.test.loyalty';

/** One fake gateway state store for every test app, so the tenant API, jobs and admin-api agree. */
const FAKE_STORE = new LocalObjectStore(mkdtempSync(join(tmpdir(), 'lp-fake-gw-')));
export const FAKE_SECRET = 'test-fake-gateway-secret-0123456789';

/** Platform switch `billing.gateway_enabled` (ADR 0022): off by default; gateway tests turn it on. */
export async function setGatewayFlag(on: boolean) {
  const c = new pg.Client({ connectionString: TEST_DB.platform });
  await c.connect();
  await c.query(`update platform_settings set value = $1::jsonb where key = 'billing.gateway_enabled'`, [JSON.stringify(on)]);
  await c.end();
}
export const API_URL = 'https://api.test.invalid';

export const CARD_APP_URL = 'https://card.test.invalid';
/** Public website origin and sales inbox (P15 contact form). */
export const SITE_ORIGIN = 'https://site.test.invalid';
export const CONTACT_INBOX = 'sales@test.invalid';
/** Turnstile stand-in: this token passes, any other fails (no network in tests). */
export const CAPTCHA_OK = 'turnstile-test-pass';
const FAKE_CAPTCHA = { verify: async (token: string) => token === CAPTCHA_OK };
export const TOKEN_KEYS: TokenKeys = {
  peppers: new Map([[1, Buffer.alloc(32, 3)]]),
  pepperVersion: 1,
  qrKeys: new Map([[1, Buffer.alloc(32, 5)]]),
  qrVersion: 1,
};

export function tenantApp(
  opts: { poolMax?: number; allowUnconfirmedTax?: boolean; noGateway?: boolean; walletProviders?: Partial<Record<WalletProviderId, WalletProvider>>; tokens?: TokenKeys; mfaRing?: KeyRing; appleAuth?: { keys: ReadonlyMap<number, Buffer>; version: number } } = {},
): TestApp {
  const tokens = opts.tokens ?? TOKEN_KEYS;
  const raw = createDb(TEST_DB.app, { max: opts.poolMax ?? 4 });
  const email = new CaptureEmailSender();
  const config = tenantAuthConfig({ allowedOrigin: APP_ORIGIN, csrfSecret: KEY, publicAppUrl: APP_ORIGIN, ...(opts.mfaRing ? { mfaRing: opts.mfaRing } : { mfaKey: KEY }) });
  const boss = createBoss(TEST_DB.app, { migrate: false, supervise: false, schedule: false });
  const started = boss.start();
  const store = new LocalObjectStore(mkdtempSync(join(tmpdir(), 'lp-store-')));
  const jobs = pgBossQueue(boss, started);
  const fake = new FakeProvider(FAKE_STORE, FAKE_SECRET, API_URL);
  const billingNoDb = { allowUnconfirmedTax: opts.allowUnconfirmedTax ?? true, provider: opts.noGateway ? null : fake, store, jobs, appUrl: APP_ORIGIN, apiUrl: API_URL };
  const walletNoDb = {
    tokens,
    providers: opts.walletProviders ?? { apple: new FakeWalletProvider('apple'), google: new FakeWalletProvider('google') },
    jobs,
    appleAuth: opts.appleAuth ?? { keys: new Map([[1, APPLE_AUTH_KEY]]), version: 1 },
    applePassTypeId: TEST_PASS_TYPE_ID,
    ticketKey: WALLET_TICKET_KEY,
    publicApiUrl: API_URL,
    healthTtlMs: 0,
  };
  const app = buildApp({
    surface: 'tenant',
    logger: silent,
    ping: async () => {},
    auth: { db: raw.db, config, email },
    customers: { tokens, cardAppUrl: CARD_APP_URL, store, jobs, captcha: FAKE_CAPTCHA },
    billing: billingNoDb,
    wallet: walletNoDb,
    contact: { captcha: FAKE_CAPTCHA, inbox: CONTACT_INBOX, siteOrigin: SITE_ORIGIN },
  });
  const restoreSignals = setWalletSignalQueue(jobs);
  const handle: DbHandle = {
    ...raw,
    close: async () => {
      restoreSignals();
      await started.catch(() => undefined);
      await boss.stop({ graceful: false, wait: true });
      await raw.close();
    },
  };
  return { app, email, handle, store, billing: { ...billingNoDb, db: raw.db }, fake, wallet: { ...walletNoDb, db: raw.db } };
}

export function platformApp(opts: { allowUnconfirmedTax?: boolean } = {}): TestApp {
  const raw = createDb(TEST_DB.platform, { max: 4 });
  const email = new CaptureEmailSender();
  const config = platformAuthConfig({ allowedOrigin: ADMIN_ORIGIN, csrfSecret: KEY, mfaKey: KEY });
  const boss = createBoss(TEST_DB.platform, { migrate: false, supervise: false, schedule: false });
  const started = boss.start();
  const store = new LocalObjectStore(mkdtempSync(join(tmpdir(), 'lp-store-')));
  const fake = new FakeProvider(FAKE_STORE, FAKE_SECRET, API_URL);
  const billingNoDb = { allowUnconfirmedTax: opts.allowUnconfirmedTax ?? true, provider: fake, store, jobs: pgBossQueue(boss, started), appUrl: APP_ORIGIN, apiUrl: API_URL };
  const app = buildApp({ surface: 'platform', logger: silent, ping: async () => {}, auth: { db: raw.db, config, email }, billing: billingNoDb, platform: { appUrl: APP_ORIGIN, jobs: billingNoDb.jobs } });
  const handle: DbHandle = {
    ...raw,
    close: async () => {
      await started.catch(() => undefined);
      await boss.stop({ graceful: false, wait: true });
      await raw.close();
    },
  };
  return { app, email, handle, store, billing: { ...billingNoDb, db: raw.db }, fake, wallet: { db: raw.db, tokens: TOKEN_KEYS, providers: {}, publicApiUrl: API_URL } };
}

export const uniqueEmail = () => `user-${randomUUID().slice(0, 8)}@example.com`;
export const uniqueIp = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

/** Extracts a cookie value from Set-Cookie (supertest won't replay Secure cookies over http). */
export function cookieValue(res: Response, name: string): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | string | undefined;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const line = list.find((c) => c.startsWith(`${name}=`));
  return line?.slice(name.length + 1).split(';')[0];
}

export const tokenFromLink = (link: string) => decodeURIComponent(link.split('#token=')[1] ?? '');

/** POST with the surface origin (and optional session cookie / CSRF token). */
export function post(app: Express, path: string, origin: string, opts: { cookie?: string; csrf?: string; ip?: string } = {}) {
  let r = request(app).post(path).set('Origin', origin);
  if (opts.cookie) r = r.set('Cookie', opts.cookie);
  if (opts.csrf) r = r.set('X-CSRF-Token', opts.csrf);
  return r.set('X-Forwarded-For', opts.ip ?? uniqueIp());
}

export async function registerVerified(t: TestApp, email = uniqueEmail(), password = STRONG_PASSWORD): Promise<string> {
  await post(t.app, '/api/v1/auth/register', APP_ORIGIN).send({ email, password, fullName: 'Test User' }).expect(202);
  const link = t.email.lastTo(email)?.link;
  if (!link) throw new Error('no verification email captured');
  await post(t.app, '/api/v1/auth/verify-email', APP_ORIGIN).send({ token: tokenFromLink(link) }).expect(204);
  return email;
}

export async function loginStaff(t: TestApp, email: string, password = STRONG_PASSWORD, totp?: string) {
  const res = await post(t.app, '/api/v1/auth/login', APP_ORIGIN).send({ email, password, ...(totp ? { totp } : {}) });
  const token = cookieValue(res, '__Host-lp_staff');
  return { res, cookie: token ? `__Host-lp_staff=${token}` : undefined, csrf: res.body.csrfToken as string | undefined };
}

/** Any-method request on the tenant surface with Origin, optional session cookie and CSRF token. */
export function call(
  app: Express,
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
  path: string,
  s: { cookie?: string | undefined; csrf?: string | undefined } = {},
) {
  let r = request(app)[method](path).set('Origin', APP_ORIGIN).set('X-Forwarded-For', uniqueIp());
  if (s.cookie) r = r.set('Cookie', s.cookie);
  if (s.csrf) r = r.set('X-CSRF-Token', s.csrf);
  return r;
}

export const uniqueSlug = () => `biz-${randomUUID().slice(0, 8)}`;
/** A valid Tunisian mobile number, unique enough for one-trial-per-phone tests. */
export const uniquePhone = () => `+2162${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;

/** Registers, verifies and logs in a staff-app user. */
export async function signedInUser(t: TestApp) {
  const email = await registerVerified(t);
  const s = await loginStaff(t, email);
  if (!s.cookie || !s.csrf) throw new Error('login failed');
  const me = await call(t.app, 'get', '/api/v1/auth/me', s);
  return { email, cookie: s.cookie, csrf: s.csrf, userId: me.body.user.id as string };
}

export async function createBusiness(
  t: TestApp,
  s: { cookie: string; csrf: string },
  overrides: Record<string, unknown> = {},
) {
  const body = { categoryCode: 'barbershop', name: 'Salon Test', slug: uniqueSlug(), phone: uniquePhone(), city: 'Tunis', ...overrides };
  const res = await call(t.app, 'post', '/api/v1/onboarding/tenants', s).send(body);
  return { res, slug: body.slug as string };
}

/** Signed-in owner of a business that has started a trial on `planCode`. */
export async function trialBusiness(t: TestApp, planCode = 'pro', overrides: Record<string, unknown> = {}) {
  const u = await signedInUser(t);
  const { res, slug } = await createBusiness(t, u, overrides);
  if (res.status !== 201) throw new Error(`createBusiness: ${res.status} ${JSON.stringify(res.body)}`);
  const trial = await call(t.app, 'post', `/api/v1/t/${slug}/onboarding/start-trial`, u).send({});
  if (trial.status !== 200) throw new Error(`start-trial: ${trial.status} ${JSON.stringify(trial.body)}`);
  // Every business starts on the Trial plan (ADR 0023); tests that need another plan choose it during the trial.
  if (planCode !== 'trial') {
    const change = await call(t.app, 'post', `/api/v1/t/${slug}/billing/change-plan`, u).send({ planCode, interval: 'month' });
    if (change.status !== 200) throw new Error(`change-plan: ${change.status} ${JSON.stringify(change.body)}`);
  }
  return { u, slug, tenantId: res.body.tenant.id as string };
}

/** Password re-entry: opens the 10-minute window for sensitive actions (§6.4). */
export async function reauth(t: TestApp, s: { cookie: string; csrf: string }, password = STRONG_PASSWORD) {
  const res = await call(t.app, 'post', '/api/v1/auth/reauthenticate', s).send({ password });
  if (res.status >= 300) throw new Error(`reauth: ${res.status} ${JSON.stringify(res.body)}`);
}

export const idemKey = () => `k_${randomUUID().replace(/-/g, '')}`;

/** A platform user with TOTP enrolled and a role, logged in on admin-api (password + TOTP). */
export async function platformAdmin(p: TestApp, role: 'super_admin' | 'billing_admin' | 'support' = 'super_admin') {
  const { bootstrapPlatformAdmin } = await import('../../src/platform-admin/bootstrap.js');
  const { currentTotp } = await import('../../src/core/auth/totp.js');
  const ownerDb = createDb(TEST_DB.owner, { max: 1 });
  const email = uniqueEmail();
  const r = await bootstrapPlatformAdmin(ownerDb.db, { email, fullName: `Platform ${role}`, password: STRONG_PASSWORD, role, mfaKey: KEY, mfaKeyVersion: 1 });
  await ownerDb.close();
  const res = await post(p.app, '/api/v1/platform/auth/login', ADMIN_ORIGIN).send({ email, password: STRONG_PASSWORD, totp: currentTotp(r.totpSecret) });
  if (res.status !== 200) throw new Error(`platform login: ${res.status} ${JSON.stringify(res.body)}`);
  const token = cookieValue(res, '__Host-lp_admin');
  return { cookie: `__Host-lp_admin=${token}`, csrf: res.body.csrfToken as string, userId: r.userId, email, totpSecret: r.totpSecret };
}

/**
 * A TOTP code that the server will accept now. The server refuses a code whose 30-second step is not
 * newer than the last accepted one (replay protection, ADR 0016); tests that sign in and re-authenticate
 * within one step clear the stored step first (fixture only, owner connection).
 */
export async function freshTotp(userId: string, secret: string): Promise<string> {
  const { currentTotp } = await import('../../src/core/auth/totp.js');
  const ownerDb = createDb(TEST_DB.owner, { max: 1 });
  try {
    await ownerDb.db.updateTable('users').set({ mfa_last_totp_step: null }).where('id', '=', userId).execute();
  } finally {
    await ownerDb.close();
  }
  return currentTotp(secret);
}

/** Request on admin-api with the platform session. */
export function adminCall(p: TestApp, s: { cookie: string; csrf: string }, method: 'get' | 'post' | 'patch' | 'put', path: string) {
  return request(p.app)[method](`/api/v1/platform${path}`).set('Origin', ADMIN_ORIGIN).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf);
}
