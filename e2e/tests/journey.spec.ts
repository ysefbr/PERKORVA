import { expect, test, type Page } from '@playwright/test';
import { WEB } from '../env.js';
import { openContext, phone, q, registerOwner, showQr, uid } from '../helpers.js';

/**
 * §26.17 main end-to-end journey in three categories, in the browser, against the built apps (with the
 * production security headers), the real API and PostgreSQL. Every step also asserts database state.
 *   barbershop: per visit, reward threshold edited to 2;
 *   spa_wellness: per amount, threshold 50, suggested amount accepted once, then an override with a
 *     reason that crosses several thresholds in one visit;
 *   car_wash_detailing: per visit with the vehicle-class attribute.
 */
interface Category {
  code: string;
  name: string;
  perAmount: boolean;
  attribute: boolean;
  required: number;
}
const CATEGORIES: Category[] = [
  { code: 'barbershop', name: 'Barbershop', perAmount: false, attribute: false, required: 2 },
  { code: 'spa_wellness', name: 'Spa & wellness', perAmount: true, attribute: false, required: 50 },
  { code: 'car_wash_detailing', name: 'Car wash & detailing', perAmount: false, attribute: true, required: 2 },
];

async function onboard(page: Page, cat: Category): Promise<{ slug: string; tenantId: string; firstService: string }> {
  // 2. Category selection (from the database), business basics.
  await page.goto(`${WEB}/onboarding`);
  await page.getByRole('link', { name: cat.name }).click();
  await page.locator('#name').fill(`E2E ${cat.name} ${uid()}`);
  await page.locator('#phone').fill(phone()); // one trial per phone number (§15.1 abuse rule)
  await page.locator('#city').fill('Tunis');
  await page.getByRole('button', { name: 'Create the business' }).click();
  await page.waitForURL(/\/t\/[^/]+\/onboarding\/details/);
  const slug = new URL(page.url()).pathname.split('/')[2]!;
  const [t] = await q<{ id: string; code: string; status: string }>(
    `select t.id, c.code, t.status from tenants t join business_categories c on c.id = t.category_id where t.slug = $1`,
    [slug],
  );
  expect(t).toMatchObject({ code: cat.code, status: 'pending' });
  await page.getByText('Skip this step').click();

  // 3. Services: accept the templates, edit one, add one; fill the attribute where the category has one.
  await page.waitForURL(/onboarding\/services/);
  const firstName = page.locator('input[id$="-name"]').first();
  const templateName = await firstName.inputValue();
  await firstName.fill(`${templateName} (edited)`);
  if (cat.attribute) {
    const attr = page.locator('select[id*="-attr-vehicle_class"]').first();
    await expect(attr).toBeVisible();
    await attr.selectOption({ index: 1 });
  } else {
    await expect(page.locator('[id*="-attr-"]')).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Add my own service' }).click();
  await page.locator('input[id$="-name"]').last().fill('House special');
  await page.locator('input[id$="-price"]').last().fill('25');
  await page.getByRole('button', { name: /^Save services/ }).click();
  // No plan step (ADR 0023): saving the services starts the free trial on the Trial plan and opens loyalty.
  await page.waitForURL(/onboarding\/loyalty/);
  const services = await q<{ id: string; name: string; attrs: number }>(
    `select s.id, s.name, (select count(*)::int from service_attribute_values v where v.service_id = s.id) as attrs
       from services s where s.tenant_id = $1 order by s.created_at, s.name`,
    [t!.id],
  );
  expect(services.map((s) => s.name)).toEqual(expect.arrayContaining([`${templateName} (edited)`, 'House special']));
  if (cat.attribute) expect(services.find((s) => s.name === `${templateName} (edited)`)!.attrs).toBe(1);

  // The trial needed no payment.
  await expect(page.locator('ol li', { hasText: /^\d+\. Plan$/ })).toHaveCount(0);
  const [billing] = await q<{ status: string; plan: string; sub: string; invoices: number; payments: number }>(
    `select t.status, p.code as plan, s.status as sub,
            (select count(*)::int from invoices i where i.tenant_id = t.id) as invoices,
            (select count(*)::int from payments p where p.tenant_id = t.id) as payments
       from tenants t join subscriptions s on s.tenant_id = t.id join plans p on p.id = s.plan_id where t.id = $1`,
    [t!.id],
  );
  expect(billing).toEqual({ status: 'trial', plan: 'trial', sub: 'trialing', invoices: 0, payments: 0 });

  // 4. Loyalty: the category template, threshold edited, preview shown, saved.
  await page.locator('button').filter({ hasText: '→' }).first().click();
  await page.locator('#r-required').fill(String(cat.required));
  if (!cat.perAmount) await page.locator('#r-cooldown').selectOption('0');
  const rewardService = page.locator('#r-rservice');
  if (await rewardService.isVisible()) await rewardService.selectOption({ index: 1 });
  if (cat.perAmount) {
    const cap = page.locator('#r-cap');
    if (Number(await cap.inputValue()) > cat.required * 10) await cap.fill(String(cat.required * 10));
  }
  await expect(page.getByText('Preview', { exact: false }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL(/onboarding\/team/);
  await page.getByText('Skip — I work alone').click();
  await page.getByRole('button', { name: 'Activate the program' }).click();
  await expect(page.getByText('Your business is ready')).toBeVisible();
  const [v] = await q<{ required_points: number; earning_model: string; status: string; tstatus: string }>(
    `select v.required_points, v.earning_model, p.status, t.status as tstatus
       from loyalty_programs p join loyalty_program_versions v on v.id = p.current_version_id join tenants t on t.id = p.tenant_id where p.tenant_id = $1`,
    [t!.id],
  );
  expect(v).toMatchObject({ required_points: cat.required, earning_model: cat.perAmount ? 'per_amount' : 'per_visit', status: 'active', tstatus: 'trial' });
  return { slug, tenantId: t!.id, firstService: `${templateName} (edited)` };
}

async function recordVisit(page: Page, opts: { qr: () => Promise<Buffer>; qrValue: string; service: string; amount?: string; reason?: string }) {
  // Each visit starts with a scan, which opens the visit form directly (B-08).
  const confirm = page.getByRole('button', { name: 'Confirm visit' });
  for (let attempt = 0; attempt < 4 && !(await confirm.isVisible()); attempt++) {
    // A real decoder misses frames now and then, and the zxing loop can stall after a bad frame: show
    // the code again, and from the second attempt reopen the scanner (as staff would).
    if (attempt > 0) {
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Scan' })).toBeVisible();
    }
    await showQr(page, null);
    const png = await opts.qr();
    // Taking the card screenshot brings the customer's window forward; the counter page must be in front
    // again, or the browser throttles its camera frames and decode loop.
    await page.bringToFront();
    await showQr(page, png, opts.qrValue);
    await confirm.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
  }
  await expect(confirm).toBeVisible();
  await showQr(page, null); // the customer puts the phone away: no second scan
  const box = page.getByRole('checkbox', { name: opts.service });
  if (!(await box.isChecked())) await box.check();
  if (opts.amount !== undefined) {
    await expect(page.locator('#v-amount')).not.toHaveValue('');
    await page.locator('#v-amount').fill(opts.amount);
    if (opts.reason) await page.locator('#v-reason').fill(opts.reason);
  }
  await expect(page.getByText(/^This visit: \+/)).toBeVisible();
  await page.getByRole('button', { name: 'Confirm visit' }).click();
}

for (const cat of CATEGORIES) {
  test(`§26.17 main journey — ${cat.code}`, async ({ browser }) => {
    const staff = await openContext(browser, 'en', { camera: true });
    const page = staff.page;

    // 1. Registration and email verification.
    await registerOwner(page, `Owner ${cat.code}`);
    const { slug, tenantId, firstService } = await onboard(page, cat);

    // 5. Customer registration; the handoff link opens the card in a second browser context.
    await page.goto(`${WEB}/t/${slug}/customers/new`);
    await page.locator('#c-first').fill('Amel');
    await page.locator('#c-phone').fill(phone());
    const created = page.waitForResponse((r) => r.url().includes(`/t/${slug}/customers`) && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Register', exact: true }).click();
    const body = (await (await created).json()) as { customer: { id: string }; cardLinkUrl: string };
    await expect(page.getByRole('img', { name: /QR/ })).toBeVisible(); // handoff QR on screen
    const customerId = body.customer.id;

    const customer = await openContext(browser, 'en');
    const card = customer.page;
    const apiCalls: { url: string; cookie: string | undefined }[] = [];
    card.on('request', (r) => {
      if (r.url().includes('/api/')) apiCalls.push({ url: r.url(), cookie: r.headers()['cookie'] });
    });
    const cardData = card.waitForResponse((r) => r.url().includes('/api/v1/public/card') && r.request().method() === 'GET' && r.status() === 200);
    await card.goto(body.cardLinkUrl);
    const qrValue = ((await (await cardData).json()) as { qrValue: string }).qrValue;
    await expect(card.getByText('Hello Amel')).toBeVisible();
    const qr = card.getByRole('img', { name: 'My loyalty QR code' });
    await expect(qr).toBeVisible();

    // 6. QR scan (camera mocked with the card's own QR image).
    await page.goto(`${WEB}/t/${slug}/scan`);
    // A fresh, settled image of the card's QR for every scan (no transition captured mid-way).
    const qrPng = () => qr.screenshot({ animations: 'disabled', scale: 'css' });

    // 7–9. Visits until the reward is issued at the threshold.
    if (cat.perAmount) {
      // Suggested amount accepted once (Hammam/Facial: the suggestion from the service price)…
      await recordVisit(page, { qr: qrPng, qrValue, service: firstService });
      await expect(page.getByText(/^\+\d+/)).toBeVisible();
      await page.getByRole('button', { name: /Close|Later/ }).click();
      // …then overridden upward with a reason: one visit completing several cycles.
      await recordVisit(page, { qr: qrPng, qrValue, service: firstService, amount: String(cat.required * 2 + 5), reason: 'large package sold' });
    } else {
      for (let i = 0; i < cat.required; i++) {
        await recordVisit(page, { qr: qrPng, qrValue, service: firstService });
        if (i < cat.required - 1) await page.getByRole('button', { name: 'Close' }).click();
      }
    }
    await expect(page.getByText(/^🎉 Reward unlocked/).first()).toBeVisible();

    const visits = await q<{ points: number; amount_source: string | null; review_flags: string[] }>(
      `select points, amount_source, review_flags from visits where tenant_id = $1 and customer_id = $2 order by occurred_at`,
      [tenantId, customerId],
    );
    const ledger = await q<{ s: number }>(`select coalesce(sum(points), 0)::int as s from loyalty_ledger_entries where tenant_id = $1 and customer_id = $2`, [tenantId, customerId]);
    expect(ledger[0]!.s).toBe(visits.reduce((n, x) => n + x.points, 0));
    const rewards = await q<{ status: string }>(`select status from rewards where tenant_id = $1 and customer_id = $2`, [tenantId, customerId]);
    if (cat.perAmount) {
      expect(visits.map((x) => x.amount_source)).toEqual(['suggested', 'override']);
      expect(visits[1]!.review_flags).toContain('amount_increased');
      expect(rewards.length).toBeGreaterThanOrEqual(2); // multi-threshold visit
    } else {
      expect(visits).toHaveLength(cat.required);
      expect(rewards).toEqual([{ status: 'available' }]);
    }
    const [cycle] = await q<{ n: number }>(`select count(*)::int as n from loyalty_cycles where tenant_id = $1 and customer_id = $2 and status = 'active'`, [tenantId, customerId]);
    expect(cycle!.n).toBe(1);

    // 8. Points on the dashboard and the card.
    await card.reload();
    await expect(card.getByText(/Reward available/)).toBeVisible();

    // 10. Redemption; the card shows it used.
    await page.getByRole('button', { name: 'Redeem now' }).first().click();
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText('Reward redeemed')).toBeVisible();
    const redeemed = await q<{ n: number }>(`select count(*)::int as n from rewards where tenant_id = $1 and customer_id = $2 and status = 'redeemed'`, [tenantId, customerId]);
    expect(redeemed[0]!.n).toBe(1);
    const audit = await q<{ action: string }>(`select action from audit_logs where tenant_id = $1 and action in ('visit.created', 'reward.issued', 'reward.redeemed') group by action order by action`, [tenantId]);
    expect(audit.map((a) => a.action)).toEqual(['reward.issued', 'reward.redeemed', 'visit.created']);
    await card.goto(`${new URL(body.cardLinkUrl).origin}${new URL(body.cardLinkUrl).pathname}/rewards`);
    await expect(card.getByText('used')).toBeVisible();

    // §26.10: the card app never puts the card token in API URLs and sends no cookies.
    const token = new URL(body.cardLinkUrl).pathname.split('/c/')[1]!;
    expect(apiCalls.length).toBeGreaterThan(0);
    expect(apiCalls.filter((c) => c.url.includes(token))).toEqual([]);
    expect(apiCalls.filter((c) => c.cookie)).toEqual([]);
    // No CSP violation or uncaught error in either app.
    expect(staff.problems).toEqual([]);
    expect(customer.problems).toEqual([]);
    await customer.context.close();
    await staff.context.close();
  });
}
