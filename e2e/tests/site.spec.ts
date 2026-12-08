import { expect, test, type BrowserContext } from '@playwright/test';
import { API, CONTACT_INBOX, DATA_CATEGORY, SITE, WEB } from '../env.js';
import { lastEmail, openContext, phone, registerOwner, uid } from '../helpers.js';

/**
 * P15.9 browser tests of the public website (built, served like Vercel with the production headers):
 * every page in every locale without console errors or CSP violations; RTL; the root redirect; the 404;
 * prices equal GET /plans; a data-only category has its page; "Start free trial" carries plan, category
 * and language into sign-up; the contact form reaches the sales inbox; no cookie is ever set.
 */
const PAGES = ['', 'features', 'how-it-works', 'pricing', 'customers', 'contact', 'legal/terms', 'legal/privacy', 'legal/dpa', 'legal/imprint', `businesses/${DATA_CATEGORY.code.replace(/_/g, '-')}`];

/** Turnstile stand-in (no third-party script in tests): renders nothing and hands over a token. */
async function stubTurnstile(context: BrowserContext) {
  await context.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'window.turnstile={render:function(el,o){setTimeout(function(){o.callback("e2e-turnstile-token")},50);return "w1"},reset:function(){}};',
    }),
  );
}

test('every page renders in fr, ar and en without errors, CSP violations or cookies', async ({ browser }) => {
  for (const locale of ['fr', 'ar', 'en'] as const) {
    const w = await openContext(browser, locale);
    await stubTurnstile(w.context);
    for (const p of PAGES) {
      const res = await w.page.goto(`${SITE}/${locale}/${p ? `${p}/` : ''}`);
      expect(res?.status(), `${locale}/${p}`).toBe(200);
      await expect(w.page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
      await expect(w.page.locator('html')).toHaveAttribute('lang', locale);
      await expect(w.page.locator('h1')).toHaveCount(1);
    }
    expect(w.problems, locale).toEqual([]);
    expect(await w.context.cookies(), locale).toEqual([]);
    await w.context.close();
  }
});

test('root redirect by language, trailing slash, localized 404 and production headers', async ({ request }) => {
  const ar = await request.get(`${SITE}/`, { headers: { 'Accept-Language': 'ar-TN,ar;q=0.9' }, maxRedirects: 0 });
  expect(ar.status()).toBe(307);
  expect(ar.headers()['location']).toBe('/ar/');
  expect((await request.get(`${SITE}/`, { headers: { 'Accept-Language': 'de' }, maxRedirects: 0 })).headers()['location']).toBe('/fr/');
  const missing = await request.get(`${SITE}/en/does-not-exist/`);
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain('Page introuvable');
  const home = await request.get(`${SITE}/fr/`);
  expect(home.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(home.headers()['x-robots-tag']).toContain('noindex');
  expect(home.headers()['set-cookie']).toBeUndefined();
  expect(await (await request.get(`${SITE}/robots.txt`)).text()).toContain('Disallow: /');
});

test('prices on /pricing equal GET /plans; yearly prices on the toggle', async ({ browser, request }) => {
  const plans = ((await (await request.get(`${API}/api/v1/plans`)).json()) as { items: { code: string; prices: { month: { amountMinor: number } | null; year: { amountMinor: number } | null } }[] }).items;
  const w = await openContext(browser, 'en');
  await w.page.goto(`${SITE}/en/pricing/`);
  await expect(w.page.locator('li[data-plan]')).toHaveCount(plans.length);
  for (const p of plans) {
    const card = w.page.locator(`li[data-plan="${p.code}"]`);
    await expect(card.locator('[data-interval-price="month"] [data-amount-minor]')).toHaveAttribute('data-amount-minor', String(p.prices.month!.amountMinor));
    await expect(card.locator('[data-interval-price="year"] [data-amount-minor]')).toHaveAttribute('data-amount-minor', String(p.prices.year!.amountMinor));
  }
  await w.page.getByRole('radio', { name: 'Yearly' }).click();
  await expect(w.page.locator('[data-interval-price="year"]').first()).toBeVisible();
  await expect(w.page.locator('[data-interval-price="month"]').first()).toBeHidden();
  await w.context.close();
});

test('a category created as data only has its page, from the generic template', async ({ browser }) => {
  const w = await openContext(browser, 'en');
  await w.page.goto(`${SITE}/en/`);
  await w.page.getByRole('link', { name: DATA_CATEGORY.name.en }).first().click();
  await expect(w.page.getByRole('heading', { level: 1 })).toHaveText(`A loyalty card for ${DATA_CATEGORY.name.en}`);
  await w.page.getByRole('link', { name: 'Français' }).click();
  await expect(w.page).toHaveURL(`${SITE}/fr/businesses/e2e-generic/`);
  await w.context.close();
});

test('"Start free trial" carries plan, category and language into sign-up', async ({ browser }) => {
  const w = await openContext(browser, 'en');
  const page = w.page;
  await page.goto(`${SITE}/en/pricing/`);
  await page.locator('li[data-plan="starter"] a[data-cta="trial"]').click();
  await expect(page).toHaveURL(/\/register\?lang=en&plan=starter$/);
  await expect(page.locator('#email')).toBeVisible();
  await page.goto(`${SITE}/en/`);
  const [first] = await page.locator('a[href*="/businesses/"]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href).filter((h) => !h.includes('e2e-generic')));
  await page.goto(first!);
  const categoryCode = new URL(first!).pathname.split('/')[3]!.replace(/-/g, '_');
  await page.locator('a[data-cta="trial-category"]').click();
  await expect(page).toHaveURL(new RegExp(`/register\\?lang=en&category=${categoryCode}$`));

  // Sign up and onboard: the category step is skipped to the hinted category; no plan step (ADR 0023), and the
  // plan chosen on the website is preselected when the owner chooses a plan in Billing.
  await registerOwner(page, 'Website visitor');
  await page.goto(`${WEB}/onboarding`);
  await expect(page).toHaveURL(new RegExp(`/onboarding/business\\?category=${categoryCode}$`));
  await page.locator('#name').fill(`Site ${uid()}`);
  await page.locator('#phone').fill(phone());
  await page.locator('#city').fill('Tunis');
  await page.locator('form button[type=submit]').click();
  await page.waitForURL(/onboarding\/details/);
  await page.getByText('Skip this step').click();
  await page.getByRole('button', { name: /^Save services/ }).click();
  await page.waitForURL(/onboarding\/loyalty/);
  await page.goto(page.url().replace(/onboarding\/loyalty$/, 'billing'));
  await page.getByRole('button', { name: 'Choose a plan' }).click();
  await expect(page.getByRole('radio', { name: /Starter/ })).toBeChecked();
  await w.context.close();
});

test('the contact form reaches the sales inbox; nothing else is stored', async ({ browser }) => {
  const w = await openContext(browser, 'fr');
  await stubTurnstile(w.context);
  const page = w.page;
  await page.goto(`${SITE}/fr/contact/`);
  const email = `prospect-${uid()}@example.com`;
  await page.locator('#c-name').fill('Sami Prospect');
  await page.locator('#c-businessName').fill('Entreprise Test');
  await page.locator('#c-email').fill(email);
  await page.locator('#c-message').fill('Bonjour, une démonstration svp.');
  await page.waitForTimeout(200); // the Turnstile stand-in hands its token over
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByText('Merci ! Votre message a été envoyé.')).toBeVisible();
  const mail = await lastEmail(CONTACT_INBOX, 'contact_request');
  expect(mail.subject).toContain('Entreprise Test');
  expect(w.problems).toEqual([]);
  expect(await w.context.cookies()).toEqual([]);
  await w.context.close();
});
