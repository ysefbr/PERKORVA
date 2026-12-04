import { expect, test } from '@playwright/test';
import { CARD, WEB } from '../env.js';
import { apiBusinessWithCustomer, openContext, PASSWORD, phone, q, uid, lastEmail } from '../helpers.js';

/**
 * §26.10 journey 9: the Arabic (RTL) run of registration, onboarding and the card, with screenshots
 * attached for review. Pixel baselines are not committed: they differ per operating system and CI
 * runs on Linux. Plus §4.7: the built apps are served with the production security headers and load
 * without a single CSP violation.
 */
test('Arabic: registration, onboarding and the card are right-to-left', async ({ browser }, info) => {
  const w = await openContext(browser, 'ar');
  const page = w.page;
  const email = `ar-${uid()}@example.com`;
  await page.goto(`${WEB}/register`);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await info.attach('ar-register', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  await page.locator('#fullName').fill('مالك المحل');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('form button[type=submit]').click();
  await page.goto((await lastEmail(email, 'email_verify')).link);
  await expect.poll(async () => (await q<{ v: Date | null }>(`select email_verified_at as v from users where email = $1`, [email]))[0]?.v).not.toBeNull();
  await page.goto(`${WEB}/sign-in`);
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('form button[type=submit]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));

  const [cat] = await q<{ name: string }>(`select name->>'ar' as name from business_categories where code = 'barbershop'`);
  await page.goto(`${WEB}/onboarding`);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await info.attach('ar-category', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  await page.getByRole('link', { name: cat!.name }).click();
  await page.locator('#name').fill(`حلاقة ${uid()}`);
  await page.locator('#phone').fill(phone());
  await page.locator('#city').fill('تونس');
  await page.locator('form button[type=submit]').click();
  await page.waitForURL(/onboarding\/details/);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await info.attach('ar-details', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // The card in Arabic.
  const b = await apiBusinessWithCustomer();
  const c = await openContext(browser, 'ar');
  await c.page.goto(b.cardLinkUrl);
  await expect(c.page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(c.page.getByRole('img', { name: 'رمز QR الخاص ببطاقة الولاء' })).toBeVisible();
  await info.attach('ar-card', { body: await c.page.screenshot({ fullPage: true }), contentType: 'image/png' });

  expect(w.problems).toEqual([]);
  expect(c.problems).toEqual([]);
  await w.context.close();
  await c.context.close();
});

test('§4.7 security headers on the staff app and the card', async ({ request }) => {
  const web = await request.get(`${WEB}/`);
  const csp = web.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(web.headers()['permissions-policy']).toContain('camera=(self)');
  expect(web.headers()['x-content-type-options']).toBe('nosniff');

  const card = await request.get(`${CARD}/`);
  expect(card.headers()['referrer-policy']).toBe('no-referrer');
  expect(card.headers()['permissions-policy']).toContain('camera=()');
  expect(card.headers()['content-security-policy']).toContain("object-src 'none'");
});
