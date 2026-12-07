import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { processPaymentEvent } from '../../src/modules/billing/index.js';
import { call, createBusiness, idemKey, setGatewayFlag, signedInUser, tenantApp, trialBusiness, type TestApp } from './helpers.js';
import request from 'supertest';

/** Onboarding fixes (2026-12-08): trial availability, paid path from pending, delete, no double services. */
let t: TestApp;
beforeAll(async () => {
  t = tenantApp();
  await setGatewayFlag(true);
});
afterAll(async () => {
  await setGatewayFlag(false);
  await t.handle.close();
});

type Session = { cookie: string; csrf: string };
const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });
const status = (slug: string, u: Session) => call(t.app, 'get', `/api/v1/t/${slug}/onboarding`, u);
const item = (body: { checklist: { key: string; done: boolean; optional: boolean }[] }, key: string) => body.checklist.find((c) => c.key === key)!;

async function pendingBusiness() {
  const u = await signedInUser(t);
  const { res, slug } = await createBusiness(t, u);
  expect(res.status).toBe(201);
  return { u, slug, tenantId: res.body.tenant.id as string };
}

/** Pays the first invoice of a pending business through the fake gateway and processes the webhook. */
async function payFromPending(b: { u: Session; slug: string; tenantId: string }) {
  const co = await call(t.app, 'post', `/api/v1/t/${b.slug}/billing/checkout`, b.u).set('Idempotency-Key', idemKey()).send({ method: 'gateway', planCode: 'pro', interval: 'month' });
  expect(co.status, JSON.stringify(co.body)).toBe(201);
  return co.body as { paymentId: string };
}

async function settle(tenantId: string, paymentId: string) {
  const ref = await withTenantTx(t.handle.db, sys(tenantId), async (tx) => (await tx.selectFrom('payments').select('provider_payment_ref').where('id', '=', paymentId).executeTakeFirstOrThrow()).provider_payment_ref!);
  const { raw } = await t.fake.complete(ref, 'succeeded');
  const res = await request(t.app).post('/webhooks/payments/fake').set('Content-Type', 'application/json').set('x-fake-signature', raw.headers['x-fake-signature'] ?? '').send(raw.body);
  expect(res.status).toBe(200);
  const dedupe = (JSON.parse(raw.body) as { eventId: string }).eventId;
  const ev = await t.handle.db.selectFrom('payment_events').select('id').where('provider', '=', 'fake').where('dedupe_key', '=', dedupe).executeTakeFirstOrThrow();
  expect(await processPaymentEvent(t.billing, ev.id)).toBe('activated');
}

describe('onboarding status', () => {
  it('a new business can start a trial and the address step is optional', async () => {
    const b = await pendingBusiness();
    const s = await status(b.slug, b.u);
    expect(s.status).toBe(200);
    expect(s.body.trialAvailable).toBe(true);
    expect(s.body.paymentPending).toBe(false);
    expect(item(s.body, 'business_details').optional).toBe(true);
    expect(item(s.body, 'plan').done).toBe(false);
  });

  it("the owner's second business reports that no trial is available", async () => {
    const first = await trialBusiness(t, 'pro');
    const second = await createBusiness(t, first.u);
    const s = await status(second.slug, first.u);
    expect(s.body.trialAvailable).toBe(false);
  });

  it('a payment started from pending keeps the plan step open until it is paid, then moves to loyalty', async () => {
    const b = await pendingBusiness();
    const { paymentId } = await payFromPending(b);
    let s = await status(b.slug, b.u);
    expect(s.body.status).toBe('pending');
    expect(s.body.paymentPending).toBe(true);
    expect(item(s.body, 'plan').done).toBe(false);

    await settle(b.tenantId, paymentId);
    s = await status(b.slug, b.u);
    expect(s.body.status).toBe('active');
    expect(s.body.step).toBe('loyalty');
    expect(item(s.body, 'plan').done).toBe(true);
    expect(s.body.paymentPending).toBe(false);
  });
});

describe('deleting a business that never started', () => {
  it('archives it, hides it from the owner and frees a pending slot', async () => {
    const b = await pendingBusiness();
    const del = await call(t.app, 'delete', `/api/v1/t/${b.slug}/onboarding`, b.u);
    expect(del.status, JSON.stringify(del.body)).toBe(200);
    expect(del.body).toEqual({ archived: true });
    const me = await call(t.app, 'get', '/api/v1/auth/me', b.u);
    expect(me.body.memberships.map((m: { slug: string }) => m.slug)).not.toContain(b.slug);
    expect((await call(t.app, 'get', `/api/v1/t/${b.slug}`, b.u)).status).toBe(404);
  });

  it('is refused once a payment was started', async () => {
    const b = await pendingBusiness();
    await payFromPending(b);
    const del = await call(t.app, 'delete', `/api/v1/t/${b.slug}/onboarding`, b.u);
    expect(del.status).toBe(409);
    expect(del.body).toMatchObject({ code: 'INVALID_TRANSITION', reason: 'payment_started' });
  });

  it('is refused after the trial started (onboarding policy)', async () => {
    const b = await trialBusiness(t, 'pro');
    const del = await call(t.app, 'delete', `/api/v1/t/${b.slug}/onboarding`, b.u);
    expect(del.body.code).toBe('TENANT_STATUS_BLOCKED');
  });
});

describe('onboarding services', () => {
  it('cannot be submitted twice', async () => {
    const b = await pendingBusiness();
    const body = { custom: [{ name: 'Coupe', priceType: 'fixed', priceMinor: 15000 }] };
    const first = await call(t.app, 'post', `/api/v1/t/${b.slug}/onboarding/services`, b.u).send(body);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const again = await call(t.app, 'post', `/api/v1/t/${b.slug}/onboarding/services`, b.u).send(body);
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ code: 'INVALID_TRANSITION', reason: 'services_exist' });
  });
});
