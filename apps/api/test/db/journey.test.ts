import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { call, CARD_APP_URL, createBusiness, idemKey, signedInUser, tenantApp, uniquePhone, type TestApp } from './helpers.js';
import { addMember, invariants, setPerAmountFlag } from './loyalty-helpers.js';

/**
 * §26.17 main customer journey, API level, in three categories (barbershop per visit, spa per amount,
 * car wash per visit with an attribute). Every step asserts database state, not only responses.
 * The browser version (Playwright, camera mocked, second browser context for the card) is listed
 * in docs/phase-8-status.md.
 */
let t: TestApp;
beforeAll(async () => {
  t = tenantApp();
  await setPerAmountFlag(true);
});
afterAll(async () => {
  await setPerAmountFlag(false);
  await t.handle.close();
});

const CARD_ORIGIN = new URL(CARD_APP_URL).origin;
type S = { cookie: string; csrf: string };

async function journey(category: string, opts: { requiredPoints: number; attribute?: boolean; perAmount?: boolean }) {
  // 1–2. Registration, verification and category.
  const u = await signedInUser(t);
  const { res, slug } = await createBusiness(t, u, { categoryCode: category, name: `Journey ${category}` });
  expect(res.status).toBe(201);
  const tenantId = res.body.tenant.id as string;
  const api = (m: 'get' | 'post' | 'put' | 'patch', path: string, s: S = u) => call(t.app, m, `/api/v1/t/${slug}${path}`, s);

  // 3. Services from templates, edited; attributes where the category defines them.
  const tpl = (await call(t.app, 'get', `/api/v1/categories/${category}/templates?locale=en`, u)).body;
  const attr = tpl.serviceAttributes[0];
  const fromTemplates = tpl.services.slice(0, 2).map((s: { id: string; name: string; priceType: string; defaultPrice: { amountMinor: number } | null }, i: number) => ({
    templateId: s.id,
    name: i === 0 ? `${s.name} (edited)` : s.name,
    priceType: s.priceType,
    priceMinor: ['fixed', 'from'].includes(s.priceType) ? (s.defaultPrice?.amountMinor ?? 0) : null,
    attributes: opts.attribute && attr ? { [attr.key]: attr.enumOptions[0].value } : {},
  }));
  const created = await api('post', '/onboarding/services', u).send({ fromTemplates, custom: [] });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  if (opts.attribute) expect(created.body.services[0].attributes[attr.key]).toBe(attr.enumOptions[0].value);
  expect((await api('post', '/onboarding/start-trial').send({ planCode: 'pro', billingInterval: 'month' })).status).toBe(200);

  // 4. Loyalty: template, then edit the threshold and reward name; preview.
  const lt = (await api('get', '/loyalty/templates?locale=en')).body.items[0];
  const rules = { ...lt.rules, requiredPoints: opts.requiredPoints, minMinutesBetweenVisits: 0, reward: { ...lt.rules.reward, name: `${lt.rules.reward.name} (edited)` } };
  // The cap must stay ≤ 10 × the threshold (§9.7): lowering the threshold lowers the cap too.
  if (rules.maxPointsPerVisit) rules.maxPointsPerVisit = Math.min(rules.maxPointsPerVisit, opts.requiredPoints * 10);
  if (rules.reward.type === 'free_service' && !rules.reward.serviceId) rules.reward.serviceId = created.body.services[0].id;
  const preview = await api('post', '/loyalty/program/preview?locale=en').send({ rules });
  expect(preview.status, JSON.stringify(preview.body)).toBe(200);
  expect((await api('put', '/loyalty/program?locale=en').send(rules)).status).toBe(200);
  expect((await api('post', '/onboarding/activate-program')).status).toBe(200);

  // 5. Customer registration; the handoff link opens the card in a "second browser".
  const cust = await api('post', '/customers').set('Idempotency-Key', idemKey()).send({ firstName: 'Journey', phone: uniquePhone(), marketingConsent: { granted: true, channels: ['sms'] } });
  expect(cust.status).toBe(201);
  const customerId = cust.body.customer.id as string;
  const token = (cust.body.cardLinkUrl as string).split('/c/')[1]!;
  const card = () => request(t.app).get('/api/v1/public/card?locale=en').set('Origin', CARD_ORIGIN).set('Authorization', `Card ${token}`);
  const first = await card();
  expect(first.status).toBe(200);

  // 6. QR scan (the card's QR value, as the camera would read it).
  const scan = await api('post', '/qr/resolve').send({ payload: first.body.qrValue });
  expect(scan.body.customer.id).toBe(customerId);

  // 7. Visit confirmation.
  const branchId = (await api('get', '/branches')).body.items[0].id as string;
  const serviceId = created.body.services[0].id as string;
  const visitBody = (extra: Record<string, unknown> = {}) => ({ customerId, branchId, source: 'qr_scan', lines: [{ serviceId, quantity: 1 }], ...extra });
  const visits: { status: number; body: Record<string, unknown> }[] = [];
  if (opts.perAmount) {
    const quote = await api('post', '/visits/quote').send(visitBody());
    const suggested = quote.body.suggestedEligibleAmountMinor as number | null;
    // Suggested amount accepted once (or entered when the price is variable)…
    visits.push(await api('post', '/visits').set('Idempotency-Key', idemKey()).send(visitBody({ eligibleAmountMinor: suggested ?? 50000 })));
    // …and overridden once, upward, by a manager with a reason (DEC-35).
    const manager = await addMember(t, tenantId, 'manager');
    visits.push(
      await call(t.app, 'post', `/api/v1/t/${slug}/visits`, manager)
        .set('Idempotency-Key', idemKey())
        .send(visitBody({ eligibleAmountMinor: (suggested ?? 50000) + 10000, amountOverrideReason: 'extra product sold' })),
    );
    // 9. A multi-threshold visit.
    visits.push(await api('post', '/visits').set('Idempotency-Key', idemKey()).send(visitBody({ eligibleAmountMinor: opts.requiredPoints * 2 * 1000 + 5000, amountOverrideReason: 'large package' })));
  } else {
    for (let i = 0; i < opts.requiredPoints; i++) visits.push(await api('post', '/visits').set('Idempotency-Key', idemKey()).send(visitBody()));
  }
  for (const v of visits) expect(v.status, JSON.stringify(v.body)).toBe(201);
  if (opts.perAmount) expect(((visits[1]!.body.visit as { reviewFlags: string[] }).reviewFlags)).toContain('amount_increased');
  if (opts.perAmount) expect((visits[2]!.body.rewardsIssued as unknown[]).length).toBeGreaterThanOrEqual(2);

  // 8. Points on the dashboard and the card.
  const overview = (await api('get', '/analytics/overview')).body;
  expect(overview.visitsToday).toBe(visits.length);
  const after = (await card()).body;
  expect(after.rewards.available.length).toBeGreaterThanOrEqual(1);

  // 10. Redemption; the card reflects it.
  const reward = after.rewards.available[0];
  const redeemed = await api('post', `/rewards/${reward.id}/redeem`).set('Idempotency-Key', idemKey()).send({ branchId });
  expect(redeemed.body.reward.status).toBe('redeemed');
  expect((await card()).body.rewards.available.map((r: { id: string }) => r.id)).not.toContain(reward.id);

  // Database state: ledger, cycles, rewards, audit, invariants.
  expect(await invariants(t, tenantId, customerId)).toEqual([]);
  await withTenantTx(t.handle.db, { tenantId, userId: null, actorType: 'system' }, async (tx) => {
    const earned = await tx.selectFrom('loyalty_ledger_entries').select((eb) => eb.fn.sum<number>('points').as('s')).where('tenant_id', '=', tenantId).where('customer_id', '=', customerId).executeTakeFirstOrThrow();
    const visitPoints = await tx.selectFrom('visits').select((eb) => eb.fn.sum<number>('points').as('s')).where('tenant_id', '=', tenantId).where('customer_id', '=', customerId).executeTakeFirstOrThrow();
    expect(Number(earned.s)).toBe(Number(visitPoints.s));
    const completed = await tx.selectFrom('loyalty_cycles').select('id').where('tenant_id', '=', tenantId).where('status', '=', 'completed').execute();
    const rewards = await tx.selectFrom('rewards').select(['status']).where('tenant_id', '=', tenantId).execute();
    expect(rewards).toHaveLength(completed.length);
    expect(rewards.filter((r) => r.status === 'redeemed')).toHaveLength(1);
    const actions = (await tx.selectFrom('audit_logs').select('action').where('tenant_id', '=', tenantId).execute()).map((a) => a.action);
    for (const a of ['tenant.created', 'loyalty.program_changed', 'loyalty.program_activated', 'customer.created', 'visit.created', 'reward.issued', 'reward.redeemed']) expect(actions, a).toContain(a);
    if (opts.perAmount) expect(actions).toContain('visit.amount_overridden');
  });
}

describe('§26.17 main journey (API level)', () => {
  it('barbershop, per visit, free service', async () => {
    await journey('barbershop', { requiredPoints: 3 });
  });
  it('spa, per amount, suggested and overridden amounts, multi-threshold visit', async () => {
    await journey('spa_wellness', { requiredPoints: 50, perAmount: true });
  });
  it('car wash, per visit, with the vehicle-class attribute', async () => {
    await journey('car_wash_detailing', { requiredPoints: 2, attribute: true });
  });
});
