import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import pg from 'pg';
import { OUTBOX, SUPER_URL, WEB } from './env.js';

export const PASSWORD = 'correct-horse-battery-42';
export const uid = () => Math.random().toString(36).slice(2, 8);
export const phone = () => `+2162${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;

/** Superuser query on the e2e database (RLS does not apply): database-state assertions only. */
export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: SUPER_URL });
  await c.connect();
  try {
    return (await c.query(text, params)).rows as T[];
  } finally {
    await c.end();
  }
}

/** The latest message to `to` in the file outbox (EMAIL_MODE=file). */
export async function lastEmail(to: string, template: string): Promise<{ link: string; subject: string }> {
  const file = join(OUTBOX, 'outbox.jsonl');
  let found: { link: string; subject: string } | undefined;
  await expect
    .poll(() => {
      if (!existsSync(file)) return false;
      const lines = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { to: string; template: string; link: string; subject: string });
      found = lines.reverse().find((m) => m.to === to && m.template === template);
      return !!found;
    })
    .toBe(true);
  return found!;
}

/**
 * Camera mock (§26.10 "camera mocked"): getUserMedia returns a canvas stream showing the customer's QR,
 * and BarcodeDetector reports the QR value while the code is in view. The scanner's own loop, lookup and
 * visit form run unchanged; only the image decoding (a third-party library) is stood in for, because the
 * zxing loop proved intermittent on a loaded CI-like machine.
 */
const FAKE_CAMERA = `(() => {
  const canvas = document.createElement('canvas');
  canvas.width = 640; canvas.height = 640;
  const ctx = canvas.getContext('2d');
  let img = null;
  const paint = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 640, 640); if (img) ctx.drawImage(img, 80, 80, 480, 480); };
  setInterval(paint, 100); paint();
  let value = null;
  window.__lpShowQr = (src, v) => new Promise((resolve) => { value = v || null; if (!src) { img = null; paint(); resolve(true); return; } const i = new Image(); i.onload = () => { img = i; paint(); resolve(true); }; i.src = src; });
  window.BarcodeDetector = class { static async getSupportedFormats() { return ['qr_code']; } async detect() { return img && value ? [{ rawValue: value }] : []; } };
  const md = navigator.mediaDevices || {};
  md.getUserMedia = async () => canvas.captureStream(10);
  if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: md });
})();`;

export async function showQr(page: Page, png: Buffer | null, value: string | null = null): Promise<void> {
  await page.evaluate(
    ([src, v]) => (window as unknown as { __lpShowQr: (s: string | null, v: string | null) => Promise<boolean> }).__lpShowQr(src, v),
    [png ? `data:image/png;base64,${png.toString('base64')}` : null, value] as const,
  );
}

export interface Watched {
  context: BrowserContext;
  page: Page;
  /** CSP violations and page errors seen so far. */
  problems: string[];
}

/** A browser context in the given language, recording CSP violations and uncaught errors. */
export async function openContext(browser: Browser, locale: 'en' | 'fr' | 'ar', opts: { camera?: boolean } = {}): Promise<Watched> {
  const context = await browser.newContext({ locale: locale === 'en' ? 'en-US' : locale === 'fr' ? 'fr-FR' : 'ar-TN' });
  await context.addInitScript((l) => localStorage.setItem('lp.locale', l), locale);
  if (opts.camera) await context.addInitScript(FAKE_CAMERA);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  return { context, page, problems };
}

/** Register → verify by email → sign in (journey step 1). Returns the email. */
export async function registerOwner(page: Page, name: string): Promise<string> {
  const email = `owner-${uid()}@example.com`;
  await page.goto(`${WEB}/register`);
  await page.locator('#fullName').fill(name);
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('form button[type=submit]').click();
  await expect(page.locator('body')).toContainText(email);
  const mail = await lastEmail(email, 'email_verify');
  await page.goto(mail.link);
  await expect(page.getByRole('alert').or(page.locator('[role=status]')).first()).toBeVisible();
  await expect.poll(async () => (await q<{ v: Date | null }>(`select email_verified_at as v from users where email = $1`, [email]))[0]?.v).not.toBeNull();
  await page.goto(`${WEB}/sign-in`);
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('form button[type=submit]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
  return email;
}

/** Session on the tenant API (node side, through the staff app's same-origin proxy). */
export interface ApiSession {
  cookie: string;
  csrf: string;
}

async function call(path: string, init: { method?: string; body?: unknown; s?: ApiSession; idem?: boolean } = {}) {
  // Distinct client addresses (one proxy hop is trusted, as in production): the per-IP sign-up limit
  // (5 per hour) protects production, not this fixture.
  const ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const headers: Record<string, string> = { Origin: WEB, 'Content-Type': 'application/json', 'X-Forwarded-For': ip };
  if (init.s) Object.assign(headers, { Cookie: init.s.cookie, 'X-CSRF-Token': init.s.csrf });
  if (init.idem) headers['Idempotency-Key'] = `k_${crypto.randomUUID().replace(/-/g, '')}`;
  const res = await fetch(`${WEB}/api/v1${path}`, { method: init.method ?? 'GET', headers, ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}) });
  const text = await res.text();
  const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (res.status >= 400) throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status} ${text}`);
  return { res, json };
}

/**
 * A live per-visit business with one customer, created through the API (fast setup for tests that are
 * not about onboarding). `required` sets the reward threshold (dots up to 20, a bar above).
 */
export async function apiBusinessWithCustomer(required = 8): Promise<{ s: ApiSession; email: string; slug: string; tenantId: string; customerId: string; cardLinkUrl: string }> {
  const email = `api-${uid()}@example.com`;
  await call('/auth/register', { method: 'POST', body: { fullName: 'API Owner', email, password: PASSWORD, locale: 'en' } });
  const token = decodeURIComponent((await lastEmail(email, 'email_verify')).link.split('#token=')[1]!);
  await call('/auth/verify-email', { method: 'POST', body: { token } });
  const login = await call('/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
  const cookie = login.res.headers.get('set-cookie')!.split(';')[0]!;
  const s = { cookie, csrf: login.json.csrfToken as string };
  const slug = `pwa-${uid()}`;
  const t = await call('/onboarding/tenants', { method: 'POST', s, body: { name: `PWA ${slug}`, slug, phone: phone(), city: 'Tunis', locale: 'en', categoryCode: 'barbershop' } });
  await call(`/t/${slug}/onboarding/start-trial`, { method: 'POST', s, body: {} });
  const svc = await call(`/t/${slug}/services`, { method: 'POST', s, body: { name: 'Cut', priceType: 'fixed', priceMinor: 15000 } });
  await call(`/t/${slug}/loyalty/program`, {
    method: 'PUT',
    s,
    body: {
      earningModel: 'per_visit', pointsPerVisit: 1, requiredPoints: required, unitLabelSingular: 'visit', unitLabelPlural: 'visits',
      allServicesEligible: true, eligibleServices: [], reward: { type: 'custom', name: 'Free cut' }, rewardValidityDays: 60, minMinutesBetweenVisits: 0,
    },
  });
  await call(`/t/${slug}/loyalty/program/activate`, { method: 'POST', s });
  const c = await call(`/t/${slug}/customers`, { method: 'POST', s, idem: true, body: { firstName: 'Nour', phone: phone(), marketingConsent: { granted: false } } });
  void svc;
  return { s, email, slug, tenantId: (t.json.tenant as { id: string }).id, customerId: (c.json.customer as { id: string }).id, cardLinkUrl: c.json.cardLinkUrl as string };
}

export async function apiCall(path: string, s: ApiSession, method = 'POST', body: unknown = {}, idem = false) {
  return (await call(path, { method, s, body, idem })).json;
}

/** The open modal dialog sits in the middle of a desktop window: equal gaps left/right and top/bottom. */
export async function expectDialogCentred(page: Page) {
  const dialog = page.locator('dialog[open]');
  await expect(dialog).toBeVisible();
  const box = (await dialog.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(Math.abs(box.x - (vp.width - box.x - box.width))).toBeLessThanOrEqual(2);
  expect(Math.abs(box.y - (vp.height - box.y - box.height))).toBeLessThanOrEqual(2);
}
