import { randomUUID } from 'node:crypto';
import { pino } from 'pino';
import request, { type Response } from 'supertest';
import type { Express } from 'express';
import { buildApp } from '../../src/app.js';
import { platformAuthConfig, tenantAuthConfig } from '../../src/core/auth/config.js';
import { createDb, type DbHandle } from '../../src/core/db/pool.js';
import { CaptureEmailSender } from '../../src/core/email/email.js';
import { TEST_DB } from './env.js';

export const APP_ORIGIN = 'https://app.test.invalid';
export const ADMIN_ORIGIN = 'https://admin.test.invalid';
export const KEY = Buffer.alloc(32, 9);
export const STRONG_PASSWORD = 'correct-horse-battery-42';

const silent = pino({ level: 'silent' });

export interface TestApp {
  app: Express;
  email: CaptureEmailSender;
  handle: DbHandle;
}

export function tenantApp(): TestApp {
  const handle = createDb(TEST_DB.app, { max: 4 });
  const email = new CaptureEmailSender();
  const config = tenantAuthConfig({ allowedOrigin: APP_ORIGIN, csrfSecret: KEY, mfaKey: KEY, publicAppUrl: APP_ORIGIN });
  const app = buildApp({ surface: 'tenant', logger: silent, ping: async () => {}, auth: { db: handle.db, config, email } });
  return { app, email, handle };
}

export function platformApp(): TestApp {
  const handle = createDb(TEST_DB.platform, { max: 4 });
  const email = new CaptureEmailSender();
  const config = platformAuthConfig({ allowedOrigin: ADMIN_ORIGIN, csrfSecret: KEY, mfaKey: KEY });
  const app = buildApp({ surface: 'platform', logger: silent, ping: async () => {}, auth: { db: handle.db, config, email } });
  return { app, email, handle };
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
