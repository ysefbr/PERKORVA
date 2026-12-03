import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { CAPTCHA_OK, call, CARD_APP_URL, idemKey, tenantApp, uniquePhone, type TestApp } from './helpers.js';
import { addCustomer, loyaltyBusiness, perAmount, perVisit, post, setPerAmountFlag, visit, type Biz } from './loyalty-helpers.js';

/** Phase 7: the public card (C-01–C-07) and self sign-up (C-08), plan §19.9 and §13.1. */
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
const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });

/** A customer created by staff, with their card token. */
async function customerWithCard(b: Biz) {
  const phone = uniquePhone();
  const res = await call(t.app, 'post', `/api/v1/t/${b.slug}/customers`, b.u).set('Idempotency-Key', idemKey()).send({ firstName: 'Sami', lastName: 'Ben Ali', phone, marketingConsent: { granted: false } });
  return { id: res.body.customer.id as string, token: (res.body.cardLinkUrl as string).split('/c/')[1]!, phone };
}
const card = (token: string, path = '', query = 'locale=en') => request(t.app).get(`/api/v1/public/card${path}?${query}`).set('Origin', CARD_ORIGIN).set('Authorization', `Card ${token}`);

describe('GET /public/card (C-01, C-05, C-07)', () => {
  it('returns plain-words rules, remaining progress, locations per display settings and the consent state', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 8, rewardValidityDays: 60 }) });
    const c = await customerWithCard(b);
    await visit(t, b, c.id);
    const res = await card(c.token);
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(CARD_ORIGIN);
    expect(res.body.program).toMatchObject({ status: 'active', earningModel: 'per_visit', rules: { requiredPoints: 8, pointsPerVisit: 1, rewardValidityDays: 60, unitLabelPlural: 'washes', rewardText: 'Free wash' } });
    expect(res.body.progress).toMatchObject({ earnedPoints: 1, requiredPoints: 8, remaining: 7 });
    expect(res.body.business.locations).toHaveLength(1);
    expect(res.body.business.locations[0].openingHours).toBeNull(); // showOpeningHours is off by default
    expect(res.body.consent).toMatchObject({ granted: false, channels: [], availableChannels: ['sms', 'whatsapp', 'email'] });
    // Never the customer's phone or last name (§19.9); the business phone is shown per its setting.
    expect(JSON.stringify(res.body)).not.toContain(c.phone);
    expect(JSON.stringify(res.body)).not.toContain('Ben Ali');

    const put = await request(t.app).put('/api/v1/public/card/consent').set('Origin', CARD_ORIGIN).set('Authorization', `Card ${c.token}`).send({ granted: true, channels: ['sms'] });
    expect(put.status).toBe(204);
    expect((await card(c.token)).body.consent).toMatchObject({ granted: true, channels: ['sms'] });
  });
});

describe('GET /public/card/visits and /rewards (C-03, C-04)', () => {
  it('lists confirmed visits with location and services, hides voided ones, shows adjustments, and pages', async () => {
    const b = await loyaltyBusiness(t, { services: [{ name: 'Wash', priceMinor: 10000 }], rules: perVisit({ requiredPoints: 50 }) });
    const c = await customerWithCard(b);
    const ids: string[] = [];
    for (let i = 0; i < 23; i++) ids.push((await visit(t, b, c.id)).body.visit.id);
    await post(t, b, `/visits/${ids[0]}/void`, { reason: 'wrong customer' });
    await post(t, b, `/customers/${c.id}/loyalty-adjustments`, { points: 2, kind: 'goodwill', reason: 'sorry for the wait' });
    const p1 = await card(c.token, '/visits');
    expect(p1.status).toBe(200);
    expect(p1.body.items).toHaveLength(20);
    expect(p1.body.items[0]).toMatchObject({ kind: 'adjustment', points: 2, branchName: null });
    expect(p1.body.items[1]).toMatchObject({ kind: 'visit', points: 1, services: ['Wash'], amountMinor: null });
    expect(p1.body.items[1].branchName).toBeTruthy();
    const p2 = await card(c.token, '/visits', `cursor=${p1.body.nextCursor}`);
    expect(p2.body.items).toHaveLength(3); // 22 confirmed visits + 1 adjustment = 23
    expect(p2.body.nextCursor).toBeNull();
    expect(JSON.stringify([...p1.body.items, ...p2.body.items])).not.toContain('recordedBy');
  });

  it('shows the eligible amount for spend-based visits; recalculation-replaced rewards are hidden', async () => {
    const b = await loyaltyBusiness(t, { services: [{ name: 'Care', priceType: 'variable' }], rules: perAmount() });
    const c = await customerWithCard(b);
    await visit(t, b, c.id, { eligibleAmountMinor: '145.500' });
    const big = await visit(t, b, c.id, { eligibleAmountMinor: 210000 });
    expect((await card(c.token, '/visits')).body.items[1]).toMatchObject({ kind: 'visit', points: 145, amountMinor: 145500, currency: 'TND' });
    expect((await card(c.token, '/rewards')).body.items).toHaveLength(1);
    await post(t, b, `/visits/${big.body.visit.id}/void`, { reason: 'refunded in full' });
    expect((await card(c.token, '/rewards')).body.items).toEqual([]);
  });

  it('a replaced card link cannot read history', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit() });
    const c = await customerWithCard(b);
    await post(t, b, `/customers/${c.id}/credentials/rotate`, { kinds: ['card_link'], reason: 'phone lost' });
    const res = await card(c.token, '/visits');
    expect(res.status).toBe(410);
    expect(res.body.code).toBe('CARD_LINK_REPLACED');
  });
});

describe('self sign-up (C-08, §13.1)', () => {
  const join = (slug: string, body: Record<string, unknown>, ip = '10.9.9.9') =>
    request(t.app).post(`/api/v1/public/join/${slug}`).set('Origin', CARD_ORIGIN).set('X-Forwarded-For', ip).send({ firstName: 'Nour', consent: { granted: true, channels: ['sms'] }, turnstileToken: CAPTCHA_OK, locale: 'ar', ...body });
  const ip = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const enable = (b: Biz) => call(t.app, 'patch', `/api/v1/t/${b.slug}`, b.u).send({ settings: { selfSignupEnabled: true } });

  it('is closed (404) until enabled, and unknown slugs look the same', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit() });
    expect((await request(t.app).get(`/api/v1/public/join/${b.slug}`)).status).toBe(404);
    expect((await join(b.slug, { phone: uniquePhone() }, ip())).status).toBe(404);
    expect((await request(t.app).get('/api/v1/public/join/no-such-business')).body.code).toBe('TENANT_NOT_FOUND');
    expect((await enable(b)).status).toBe(200);
    const info = await request(t.app).get(`/api/v1/public/join/${b.slug}?locale=fr`);
    expect(info.status).toBe(200);
    expect(info.body.business).toMatchObject({ name: 'Salon Test', iconKey: expect.any(String) });
  });

  it('new phone → 201 card link; same phone → neutral 202; bad Turnstile → 400; customer source and consent recorded', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit() });
    await enable(b);
    const phone = uniquePhone();
    expect((await join(b.slug, { phone, turnstileToken: 'wrong' }, ip())).status).toBe(400);
    const ok = await join(b.slug, { phone }, ip());
    expect(ok.status).toBe(201);
    const token = (ok.body.cardLinkUrl as string).split('/c/')[1]!;
    expect((await card(token)).body.customer.firstName).toBe('Nour');
    const again = await join(b.slug, { phone, firstName: 'Other' }, ip());
    expect(again.status).toBe(202);
    expect(again.body).toEqual({ message: 'request_received' });
    await withTenantTx(t.handle.db, sys(b.tenantId), async (tx) => {
      const c = await tx.selectFrom('customers').select(['source', 'preferred_locale', 'marketing_channels']).where('tenant_id', '=', b.tenantId).where('phone_e164', '=', phone).executeTakeFirstOrThrow();
      expect(c).toEqual({ source: 'self_signup', preferred_locale: 'ar', marketing_channels: ['sms'] });
      const events = await tx.selectFrom('customer_consent_events').select('source').where('tenant_id', '=', b.tenantId).execute();
      expect(events.map((e) => e.source)).toEqual(['self_signup']);
    });
  });

  it('a full plan answers the same neutral 202 and alerts the owner through the audit trail', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit() });
    await enable(b);
    await addCustomer(t, b);
    await withTenantTx(t.handle.db, sys(b.tenantId), (tx) =>
      tx.updateTable('subscriptions').set({ entitlement_overrides: JSON.stringify({ customers_limit: 1 }) as never }).where('tenant_id', '=', b.tenantId).execute(),
    );
    const res = await join(b.slug, { phone: uniquePhone() }, ip());
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ message: 'request_received' });
    await withTenantTx(t.handle.db, sys(b.tenantId), async (tx) => {
      const a = await tx.selectFrom('audit_logs').select(['action', 'metadata']).where('tenant_id', '=', b.tenantId).where('action', '=', 'customer.self_signup_blocked').executeTakeFirstOrThrow();
      expect(a.metadata).toMatchObject({ reason: 'customers_limit', limit: 1 });
    });
  });

  it('is limited to 5 sign-ups per hour per IP', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit() });
    await enable(b);
    const same = ip();
    for (let i = 0; i < 5; i++) expect((await join(b.slug, { phone: uniquePhone() }, same)).status).toBe(201);
    const sixth = await join(b.slug, { phone: uniquePhone() }, same);
    expect(sixth.status).toBe(429);
  });
});
