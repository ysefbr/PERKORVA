import { sql } from 'kysely';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { currentTotp } from '../../src/core/auth/totp.js';
import { clock } from '../../src/core/db/clock.js';
import { createDb } from '../../src/core/db/pool.js';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { processPaymentEvent, reconcilePayments, runLifecycle } from '../../src/modules/billing/index.js';
import { bootstrapPlatformAdmin } from '../../src/platform-admin/bootstrap.js';
import { TEST_DB } from './env.js';
import {
  ADMIN_ORIGIN,
  call,
  idemKey,
  KEY,
  platformApp,
  post,
  reauth,
  setGatewayFlag,
  STRONG_PASSWORD,
  tenantApp,
  trialBusiness,
  uniqueEmail,
  type TestApp,
} from './helpers.js';
import { loyaltyBusiness, perAmount, setPerAmountFlag } from './loyalty-helpers.js';

let t: TestApp;
let p: TestApp;

beforeAll(async () => {
  t = tenantApp();
  p = platformApp();
  await setGatewayFlag(true);
});
afterAll(async () => {
  await setGatewayFlag(false);
  await t.handle.close();
  await p.handle.close();
});
afterEach(() => clock.setOverride(null));

type Session = { cookie: string; csrf: string };
const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });
const DAY = 86_400_000;

async function tenantState(tenantId: string) {
  return withTenantTx(t.handle.db, sys(tenantId), async (tx) => ({
    tenant: await tx.selectFrom('tenants').select(['status', 'grace_ends_at']).where('id', '=', tenantId).executeTakeFirstOrThrow(),
    subs: await tx.selectFrom('subscriptions').selectAll().where('tenant_id', '=', tenantId).orderBy('created_at').execute(),
    invoices: await tx.selectFrom('invoices').selectAll().where('tenant_id', '=', tenantId).orderBy('issued_at').orderBy('id').execute(),
    payments: await tx.selectFrom('payments').selectAll().where('tenant_id', '=', tenantId).orderBy('created_at').execute(),
    audit: await tx.selectFrom('audit_logs').select(['action', 'actor_type', 'actor_user_id', 'metadata']).where('tenant_id', '=', tenantId).orderBy('created_at').orderBy('id').execute(),
  }));
}

async function gatewayCheckout(biz: { slug: string; u: Session }, body: Record<string, unknown> = { planCode: 'pro', interval: 'month' }) {
  const res = await call(t.app, 'post', `/api/v1/t/${biz.slug}/billing/checkout`, biz.u).set('Idempotency-Key', idemKey()).send({ method: 'gateway', ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { invoiceId: string; paymentId: string; redirectUrl: string };
}

async function refOf(tenantId: string, paymentId: string): Promise<string> {
  return withTenantTx(t.handle.db, sys(tenantId), async (tx) => (await tx.selectFrom('payments').select('provider_payment_ref').where('id', '=', paymentId).executeTakeFirstOrThrow()).provider_payment_ref!);
}

/** Sends a webhook through the real HTTP ingestion route; returns the stored event id. */
async function deliver(raw: { body: string; headers: Record<string, string> }) {
  const res = await request(t.app).post('/webhooks/payments/fake').set('Content-Type', 'application/json').set('x-fake-signature', raw.headers['x-fake-signature'] ?? '').send(raw.body);
  expect(res.status).toBe(200);
  const dedupe = (JSON.parse(raw.body) as { eventId: string }).eventId;
  const ev = await t.handle.db.selectFrom('payment_events').select('id').where('provider', '=', 'fake').where('dedupe_key', '=', dedupe).executeTakeFirstOrThrow();
  return ev.id;
}

const auditActions = (rows: { action: string }[]) => rows.map((r) => r.action);

async function platformLogin(role: 'super_admin' | 'billing_admin' | 'support' = 'billing_admin'): Promise<Session> {
  const ownerDb = createDb(TEST_DB.owner, { max: 1 });
  const email = uniqueEmail();
  const r = await bootstrapPlatformAdmin(ownerDb.db, { email, fullName: 'Billing Admin', password: STRONG_PASSWORD, role, mfaKey: KEY, mfaKeyVersion: 1 });
  await ownerDb.close();
  const res = await post(p.app, '/api/v1/platform/auth/login', ADMIN_ORIGIN).send({ email, password: STRONG_PASSWORD, totp: currentTotp(r.totpSecret) });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('__Host-lp_admin='))!.split(';')[0]!;
  return { cookie, csrf: res.body.csrfToken as string };
}

function admin(s: Session, method: 'get' | 'post' | 'patch' | 'put', path: string) {
  return request(p.app)[method](`/api/v1/platform${path}`).set('Origin', ADMIN_ORIGIN).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf);
}

describe('online payment switch (ADR 0022)', () => {
  afterEach(() => setGatewayFlag(true));
  it('hides online payment until the platform enables it', async () => {
    await setGatewayFlag(false);
    const biz = await trialBusiness(t, 'pro');
    const view = () => call(t.app, 'get', `/api/v1/t/${biz.slug}/billing/subscription`, biz.u);
    const off = await view();
    expect(off.status).toBe(200);
    expect(off.body.gatewayAvailable).toBe(false);
    const gw = await call(t.app, 'post', `/api/v1/t/${biz.slug}/billing/checkout`, biz.u).set('Idempotency-Key', idemKey()).send({ method: 'gateway', planCode: 'pro', interval: 'month' });
    expect(gw.status).toBe(503);
    expect(gw.body.code).toBe('GATEWAY_UNAVAILABLE');
    expect((await tenantState(biz.tenantId)).invoices).toHaveLength(0);
    await setGatewayFlag(true);
    expect((await view()).body.gatewayAvailable).toBe(true);
  });
});

describe('checkout and webhook verification (§15.6, §26.9)', () => {
  it('activates a trial on a verified gateway payment, once, never from the redirect', async () => {
    const biz = await trialBusiness(t, 'pro');
    const co = await gatewayCheckout(biz);
    expect(co.redirectUrl).toContain('/dev/fake-gateway/fk_');
    let s = await tenantState(biz.tenantId);
    expect(s.tenant.status).toBe('trial');
    expect(s.invoices).toHaveLength(1);
    expect(s.invoices[0]!.number).toMatch(/^INV-\d{4}-\d{6}$/);
    expect(s.payments[0]!.status).toBe('pending');

    const ref = await refOf(biz.tenantId, co.paymentId);
    const { raw } = await t.fake.complete(ref, 'succeeded');
    const eventId = await deliver(raw);
    // Duplicate delivery: same event id → one stored event.
    await deliver(raw);
    expect(await t.handle.db.selectFrom('payment_events').select('id').where('provider_ref', '=', ref).execute()).toHaveLength(1);

    expect(await processPaymentEvent(t.billing, eventId)).toBe('activated');
    expect(await processPaymentEvent(t.billing, eventId)).toBe('skipped');
    // A second, distinct notification for the same payment is idempotent too.
    const second = await deliver(t.fake.webhook(ref));
    expect(await processPaymentEvent(t.billing, second)).toBe('already_settled');

    s = await tenantState(biz.tenantId);
    expect(s.tenant.status).toBe('active');
    expect(s.subs[0]!.status).toBe('active');
    expect(s.invoices[0]!.status).toBe('paid');
    expect(s.payments[0]!.status).toBe('succeeded');
    expect(auditActions(s.audit).filter((a) => a === 'billing.payment_succeeded')).toHaveLength(1);
    const ev = await t.handle.db.selectFrom('payment_events').selectAll().where('id', '=', eventId).executeTakeFirstOrThrow();
    expect(ev.verification).toBe('verified');
    expect(ev.tenant_id).toBe(biz.tenantId);
  });

  it('rejects a forged webhook (bad signature) and one whose status fetch says pending', async () => {
    const biz = await trialBusiness(t, 'pro');
    const co = await gatewayCheckout(biz);
    const ref = await refOf(biz.tenantId, co.paymentId);
    const forged = t.fake.webhook(ref);
    forged.headers['x-fake-signature'] = '0'.repeat(64);
    const e1 = await deliver(forged);
    expect(await processPaymentEvent(t.billing, e1)).toBe('rejected');
    // Correctly signed, but the provider still reports `pending` (e.g. a replayed or premature notification).
    const e2 = await deliver(t.fake.webhook(ref));
    expect(await processPaymentEvent(t.billing, e2)).toBe('pending');
    const s = await tenantState(biz.tenantId);
    expect(s.tenant.status).toBe('trial');
    expect(s.payments[0]!.status).toBe('pending');
    const events = await t.handle.db.selectFrom('payment_events').select(['id', 'verification']).where('id', 'in', [e1, e2]).execute();
    expect(Object.fromEntries(events.map((e) => [e.id, e.verification]))).toEqual({ [e1]: 'rejected', [e2]: 'pending' });
  });

  it('puts an amount mismatch in needs_review without touching the tenant', async () => {
    const biz = await trialBusiness(t, 'pro');
    const co = await gatewayCheckout(biz);
    const ref = await refOf(biz.tenantId, co.paymentId);
    const { raw } = await t.fake.complete(ref, 'succeeded', { amountMinor: 1000 });
    expect(await processPaymentEvent(t.billing, await deliver(raw))).toBe('needs_review');
    const s = await tenantState(biz.tenantId);
    expect(s.payments[0]!.status).toBe('needs_review');
    expect(s.invoices[0]!.status).toBe('issued');
    expect(s.tenant.status).toBe('trial');
    expect(auditActions(s.audit)).toContain('billing.payment_needs_review');
  });

  it('marks an unknown reference unmatched; rejects unparseable bodies with 400', async () => {
    const raw = t.fake.webhook('fk_000000000000000000000000');
    const id = await deliver(raw);
    expect(await processPaymentEvent(t.billing, id)).toBe('unmatched');
    const res = await request(t.app).post('/webhooks/payments/fake').set('Content-Type', 'application/json').send('not json');
    expect(res.status).toBe(400);
    await request(t.app).post('/webhooks/payments/unknown').send('{}').expect(404);
  });

  it('activates through the reconciliation cron when the webhook is lost; fails long-pending payments', async () => {
    const biz = await trialBusiness(t, 'pro');
    const co = await gatewayCheckout(biz);
    const ref = await refOf(biz.tenantId, co.paymentId);
    await t.fake.complete(ref, 'succeeded'); // webhook never delivered
    const counts = await reconcilePayments(t.billing, new Date(Date.now() + 11 * 60_000));
    expect(counts.activated).toBeGreaterThanOrEqual(1);
    expect((await tenantState(biz.tenantId)).tenant.status).toBe('active');

    const other = await trialBusiness(t, 'pro');
    const co2 = await gatewayCheckout(other);
    await reconcilePayments(t.billing, new Date(Date.now() + 25 * 3_600_000));
    const s = await tenantState(other.tenantId);
    expect(s.payments.find((x) => x.id === co2.paymentId)!.status).toBe('failed');
    expect(s.tenant.status).toBe('trial');
  });

  it('answers 503 GATEWAY_UNAVAILABLE without a gateway and offers bank transfer details', async () => {
    const noGw = tenantApp({ noGateway: true });
    try {
      const biz = await trialBusiness(noGw, 'pro');
      const gw = await call(noGw.app, 'post', `/api/v1/t/${biz.slug}/billing/checkout`, biz.u).set('Idempotency-Key', idemKey()).send({ method: 'gateway', planCode: 'pro', interval: 'month' });
      expect(gw.status).toBe(503);
      expect(gw.body.code).toBe('GATEWAY_UNAVAILABLE');
      const manual = await call(noGw.app, 'post', `/api/v1/t/${biz.slug}/billing/checkout`, biz.u).set('Idempotency-Key', idemKey()).send({ method: 'manual_transfer', planCode: 'pro', interval: 'month' });
      expect(manual.status).toBe(200);
      expect(manual.body.reference).toMatch(/^INV-/);
      expect(manual.body.amountDueMinor).toBe(59000 + 11210 + 1000);
    } finally {
      await noGw.handle.close();
    }
  });

  it('blocks invoices while tax rules are unconfirmed (production hard block, EXT-05)', async () => {
    const strict = tenantApp({ allowUnconfirmedTax: false });
    try {
      const biz = await trialBusiness(strict, 'pro');
      const res = await call(strict.app, 'post', `/api/v1/t/${biz.slug}/billing/checkout`, biz.u).set('Idempotency-Key', idemKey()).send({ method: 'manual_transfer', planCode: 'starter', interval: 'month' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('TAX_RULES_UNCONFIRMED');
      expect(res.body.missing).toEqual(expect.arrayContaining(['tax_rules_unconfirmed', 'seller_legal_name']));
      // Nothing changed before the refusal (no plan switch, no draft).
      const s = await tenantState(biz.tenantId);
      expect(s.invoices).toHaveLength(0);
      expect(s.subs[0]!.price_minor).toBe('59000');
    } finally {
      await strict.handle.close();
    }
  });
});

describe('invoices: numbering, tax, immutability, PDF (§15.2–§15.4)', () => {
  it('computes per-line tax, stamp duty and totals; issued invoices and their lines are immutable', async () => {
    const biz = await trialBusiness(t, 'pro');
    const co = await gatewayCheckout(biz);
    const inv = (await tenantState(biz.tenantId)).invoices.find((i) => i.id === co.invoiceId)!;
    expect([inv.subtotal_minor, inv.tax_minor, inv.stamp_duty_minor, inv.total_minor]).toEqual(['59000', '11210', '1000', '71210']);
    await expect(
      withTenantTx(t.handle.db, sys(biz.tenantId), (tx) => tx.updateTable('invoices').set({ total_minor: 1, subtotal_minor: 0, tax_minor: 0, stamp_duty_minor: 1 }).where('id', '=', inv.id).execute()),
    ).rejects.toThrow(/immutable/);
    await expect(
      withTenantTx(t.handle.db, sys(biz.tenantId), (tx) =>
        tx.insertInto('invoice_lines').values({ id: crypto.randomUUID(), tenant_id: biz.tenantId, invoice_id: inv.id, line_no: 9, kind: 'adjustment', description: 'x', unit_price_minor: 1, tax_rate_bp: 0, tax_minor: 0, line_total_minor: 1 }).execute(),
      ),
    ).rejects.toThrow(/immutable/);
    // A paid invoice cannot go back to issued.
    await expect(withTenantTx(t.handle.db, sys(biz.tenantId), (tx) => tx.updateTable('invoices').set({ status: 'draft' as never }).where('id', '=', inv.id).execute())).rejects.toThrow();
  });

  it('numbers invoices gaplessly under concurrency and after a rolled-back issuance', async () => {
    const owner = new pg.Client({ connectionString: TEST_DB.owner });
    await owner.connect();
    try {
      const businesses = await Promise.all(Array.from({ length: 6 }, () => trialBusiness(t, 'starter')));
      // A failed transaction that had taken a number leaves no hole.
      const { issueDocument } = await import('../../src/modules/billing/documents.js');
      const b0 = businesses[0]!;
      const sub0 = (await tenantState(b0.tenantId)).subs[0]!;
      await expect(
        withTenantTx(t.handle.db, sys(b0.tenantId), async (tx, now) => {
          await issueDocument(tx, t.billing, { tenantId: b0.tenantId, subscriptionId: sub0.id, kind: 'first_period', currency: 'TND', lines: [{ kind: 'subscription', description: 'x', unitPriceMinor: 1000 }], now, dueAt: now });
          throw new Error('rollback after numbering');
        }),
      ).rejects.toThrow('rollback after numbering');
      await Promise.all(businesses.map((b) => gatewayCheckout(b, { planCode: 'starter', interval: 'month' })));
      const { rows } = await owner.query<{ number: string }>(`select number from invoices where document_type = 'invoice' and number is not null`);
      // lp_owner sees nothing under forced RLS; read through the platform role instead.
      expect(rows).toHaveLength(0);
      const all = await p.handle.db.selectFrom('invoices').select('number').where('document_type', '=', 'invoice').where('number', 'is not', null).execute();
      const byYear = new Map<string, number[]>();
      for (const r of all) {
        const [, year, seq] = /^INV-(\d{4})-(\d{6})$/.exec(r.number!)!;
        byYear.set(year!, [...(byYear.get(year!) ?? []), Number(seq)]);
      }
      for (const seqs of byYear.values()) {
        seqs.sort((a, b) => a - b);
        expect(seqs).toEqual(seqs.map((_, i) => i + 1));
      }
    } finally {
      await owner.end();
    }
  });

  it('serves the invoice PDF to the business and 404 to another business', async () => {
    const biz = await trialBusiness(t, 'pro');
    const co = await gatewayCheckout(biz);
    const res = await call(t.app, 'get', `/api/v1/t/${biz.slug}/billing/invoices/${co.invoiceId}/pdf`, biz.u).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const other = await trialBusiness(t, 'pro');
    await call(t.app, 'get', `/api/v1/t/${other.slug}/billing/invoices/${co.invoiceId}/pdf`, other.u).expect(404);
    const list = await call(t.app, 'get', `/api/v1/t/${biz.slug}/billing/invoices`, biz.u);
    expect(list.body.items[0]).toMatchObject({ id: co.invoiceId, kind: 'first_period', specimen: true, status: 'issued' });
  });
});

describe('subscription lifecycle with a controlled clock (§14.4, §15.9, §26.9)', () => {
  it('trial → past_due → suspended → manual payment → active, with invoice numbers and audit rows', async () => {
    const t0 = new Date();
    clock.setOverride(t0);
    const biz = await trialBusiness(t, 'pro');
    const adminS = await platformLogin('billing_admin');

    clock.setOverride(new Date(t0.getTime() + 11 * DAY + 3_600_000));
    expect(await runLifecycle(t.billing, biz.tenantId)).toEqual(['billing.trial_ending']);
    let s = await tenantState(biz.tenantId);
    expect(s.tenant.status).toBe('trial');
    const invoice = s.invoices[0]!;
    expect(invoice.number).toMatch(/^INV-\d{4}-\d{6}$/);
    expect(invoice.due_at!.getTime()).toBe(s.subs[0]!.trial_ends_at!.getTime());
    expect(await runLifecycle(t.billing, biz.tenantId)).toEqual([]); // idempotent

    clock.setOverride(new Date(t0.getTime() + 14 * DAY + 3_600_000));
    expect(await runLifecycle(t.billing, biz.tenantId)).toEqual(['billing.trial_expired']);
    s = await tenantState(biz.tenantId);
    expect([s.tenant.status, s.subs[0]!.status]).toEqual(['past_due', 'past_due']);
    expect(s.subs[0]!.grace_ends_at!.getTime()).toBe(t0.getTime() + 21 * DAY + 3_600_000);

    clock.setOverride(new Date(t0.getTime() + 21 * DAY + 7_200_000));
    expect(await runLifecycle(t.billing, biz.tenantId)).toEqual(['billing.grace_expired']);
    s = await tenantState(biz.tenantId);
    expect([s.tenant.status, s.subs[0]!.status]).toEqual(['suspended', 'suspended']);
    // Suspended: read-only, but billing still works.
    const create = await call(t.app, 'post', `/api/v1/t/${biz.slug}/services`, biz.u).send({ name: 'Blocked', priceType: 'fixed', priceMinor: 1000 });
    expect(create.body.code).toBe('TENANT_STATUS_BLOCKED');
    expect((await call(t.app, 'get', `/api/v1/t/${biz.slug}/billing/subscription`, biz.u)).status).toBe(200);

    const reference = `VIR-${crypto.randomUUID().slice(0, 8)}`;
    const pay = await admin(adminS, 'post', '/payments/manual').send({ invoiceId: invoice.id, amountMinor: Number(invoice.total_minor), method: 'manual_transfer', reference, receivedAt: new Date(t0.getTime() + 21 * DAY).toISOString() });
    expect(pay.status, JSON.stringify(pay.body)).toBe(201);
    expect(pay.body.result).toBe('activated');
    s = await tenantState(biz.tenantId);
    expect([s.tenant.status, s.subs[0]!.status, s.invoices[0]!.status]).toEqual(['active', 'active', 'paid']);
    const now = new Date(t0.getTime() + 21 * DAY + 7_200_000);
    expect(s.subs[0]!.current_period_start.getTime()).toBe(now.getTime());
    expect(s.subs[0]!.current_period_end.getTime()).toBeGreaterThan(now.getTime() + 27 * DAY);
    const statusChanges = s.audit.filter((a) => a.action === 'tenant.status_changed').map((a) => (a.metadata as { to: string }).to);
    expect(statusChanges).toEqual(['trial', 'past_due', 'suspended', 'active']);
    const paid = s.audit.find((a) => a.action === 'billing.payment_succeeded')!;
    expect(paid.actor_type).toBe('platform');
    expect(paid.actor_user_id).toBeTruthy();

    // The same bank reference cannot be recorded twice.
    const dup = await admin(adminS, 'post', '/payments/manual').send({ invoiceId: invoice.id, amountMinor: 1000, method: 'manual_transfer', reference, receivedAt: new Date().toISOString() });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('PAYMENT_REFERENCE_EXISTS');
  });

  it('Trial plan (ADR 0023): one "choose a plan" notice and no invoice; once overdue the owner chooses a plan and pays', async () => {
    const t0 = new Date();
    clock.setOverride(t0);
    const biz = await trialBusiness(t, 'trial');
    const adminS = await platformLogin('billing_admin');

    clock.setOverride(new Date(t0.getTime() + 11 * DAY + 3_600_000));
    expect(await runLifecycle(t.billing, biz.tenantId)).toEqual(['billing.trial_ending']);
    let s = await tenantState(biz.tenantId);
    expect(s.invoices).toHaveLength(0);
    expect(s.subs[0]!.trial_notified_at).not.toBeNull();
    expect(await runLifecycle(t.billing, biz.tenantId)).toEqual([]); // one notice only

    clock.setOverride(new Date(t0.getTime() + 14 * DAY + 3_600_000));
    expect(await runLifecycle(t.billing, biz.tenantId)).toEqual(['billing.trial_expired']);
    s = await tenantState(biz.tenantId);
    expect([s.tenant.status, s.subs[0]!.status]).toEqual(['past_due', 'past_due']);

    // Overdue with nothing to pay: the owner picks a paid plan, which issues its first invoice.
    const co = await call(t.app, 'post', `/api/v1/t/${biz.slug}/billing/checkout`, biz.u).set('Idempotency-Key', idemKey()).send({ method: 'manual_transfer', planCode: 'pro', interval: 'month' });
    expect(co.status, JSON.stringify(co.body)).toBe(200);
    const view = await call(t.app, 'get', `/api/v1/t/${biz.slug}/billing/subscription`, biz.u);
    expect(view.body.plan.code).toBe('pro');
    expect(view.body.openInvoices).toHaveLength(1);

    const pay = await admin(adminS, 'post', '/payments/manual').send({ invoiceId: co.body.invoiceId, amountMinor: co.body.amountDueMinor, method: 'manual_transfer', reference: `VIR-${crypto.randomUUID().slice(0, 8)}`, receivedAt: new Date(t0.getTime() + 14 * DAY).toISOString() });
    expect(pay.status, JSON.stringify(pay.body)).toBe(201);
    s = await tenantState(biz.tenantId);
    expect([s.tenant.status, s.subs[0]!.status]).toEqual(['active', 'active']);
  });

  it('the Trial plan cannot be bought or switched to', async () => {
    const biz = await trialBusiness(t, 'pro');
    const co = await call(t.app, 'post', `/api/v1/t/${biz.slug}/billing/checkout`, biz.u).set('Idempotency-Key', idemKey()).send({ method: 'manual_transfer', planCode: 'trial', interval: 'month' });
    expect(co.body.code).toBe('PLAN_NOT_FOUND');
    const change = await call(t.app, 'post', `/api/v1/t/${biz.slug}/billing/change-plan`, biz.u).send({ planCode: 'trial', interval: 'month' });
    expect(change.body.code).toBe('PLAN_NOT_FOUND');
  });

  it('renews: invoice 7 days before period end, extends on payment; unpaid → past_due', async () => {
    const t0 = new Date();
    clock.setOverride(t0);
    const biz = await trialBusiness(t, 'starter');
    const co = await gatewayCheckout(biz, { planCode: 'starter', interval: 'month' });
    await t.fake.complete(await refOf(biz.tenantId, co.paymentId), 'succeeded');
    await reconcilePayments(t.billing, new Date(Date.now() + 11 * 60_000));
    let s = await tenantState(biz.tenantId);
    const end = s.subs[0]!.current_period_end;

    clock.setOverride(new Date(end.getTime() - 6 * DAY));
    expect(await runLifecycle(t.billing, biz.tenantId)).toEqual(['billing.renewal_invoices']);
    s = await tenantState(biz.tenantId);
    const renewal = s.invoices.find((i) => (i.billing_snapshot as { kind: string }).kind === 'renewal')!;
    expect(renewal.period_start!.getTime()).toBe(end.getTime());
    expect(renewal.due_at!.getTime()).toBe(end.getTime());

    clock.setOverride(new Date(end.getTime() + 3_600_000));
    expect(await runLifecycle(t.billing, biz.tenantId)).toEqual(['billing.period_end']);
    expect((await tenantState(biz.tenantId)).tenant.status).toBe('past_due');

    const pay = await call(t.app, 'post', `/api/v1/t/${biz.slug}/billing/checkout`, biz.u).set('Idempotency-Key', idemKey()).send({ method: 'gateway', invoiceId: renewal.id });
    expect(pay.status).toBe(201);
    await t.fake.complete(await refOf(biz.tenantId, pay.body.paymentId), 'succeeded');
    await reconcilePayments(t.billing, new Date(Date.now() + 11 * 60_000));
    s = await tenantState(biz.tenantId);
    expect([s.tenant.status, s.subs[0]!.status]).toEqual(['active', 'active']);
    // The late payer gets the invoiced period, not a period starting at payment.
    expect(s.subs[0]!.current_period_start.getTime()).toBe(renewal.period_start!.getTime());
    expect(s.subs[0]!.current_period_end.getTime()).toBe(renewal.period_end!.getTime());
  });

  it('cancels at period end (re-auth), can resume, then cancels and later archives', async () => {
    const t0 = new Date();
    clock.setOverride(t0);
    const biz = await trialBusiness(t, 'starter');
    const co = await gatewayCheckout(biz, { planCode: 'starter', interval: 'month' });
    await t.fake.complete(await refOf(biz.tenantId, co.paymentId), 'succeeded');
    await reconcilePayments(t.billing, new Date(Date.now() + 11 * 60_000));

    clock.setOverride(new Date(t0.getTime() + 20 * 60_000));
    // A fresh login counts as recent authentication; age it to prove cancel needs re-auth (§6.4).
    await t.handle.db.updateTable('sessions').set({ reauthenticated_at: new Date(Date.now() - 3_600_000) }).where('user_id', '=', biz.u.userId).execute();
    const noReauth = await call(t.app, 'post', `/api/v1/t/${biz.slug}/billing/cancel`, biz.u).send({});
    expect([noReauth.status, noReauth.body.code]).toEqual([401, 'REAUTH_REQUIRED']);
    await reauth(t, biz.u);
    expect((await call(t.app, 'post', `/api/v1/t/${biz.slug}/billing/cancel`, biz.u).send({ reason: 'closing' })).status).toBe(200);
    expect((await call(t.app, 'post', `/api/v1/t/${biz.slug}/billing/resume`, biz.u).send({})).status).toBe(200);
    expect((await call(t.app, 'post', `/api/v1/t/${biz.slug}/billing/cancel`, biz.u).send({})).status).toBe(200);
    const end = (await tenantState(biz.tenantId)).subs[0]!.current_period_end;

    clock.setOverride(new Date(end.getTime() - 6 * DAY));
    expect(await runLifecycle(t.billing, biz.tenantId)).toEqual([]); // no renewal invoice when cancelling
    clock.setOverride(new Date(end.getTime() + 60_000));
    expect(await runLifecycle(t.billing, biz.tenantId)).toEqual(['billing.period_end']);
    let s = await tenantState(biz.tenantId);
    expect([s.tenant.status, s.subs[0]!.status]).toEqual(['cancelled', 'cancelled']);

    clock.setOverride(new Date(end.getTime() + 31 * DAY));
    expect(await runLifecycle(t.billing, biz.tenantId)).toEqual(['lifecycle.cancelled_timeout']);
    s = await tenantState(biz.tenantId);
    expect(s.tenant.status).toBe('archived');
  });
});

describe('plan changes and entitlements (§15.8, §15.9)', () => {
  it('refuses a downgrade that removes the earning model the program uses (P9 acceptance)', async () => {
    await setPerAmountFlag(true);
    try {
      const b = await loyaltyBusiness(t, { plan: 'pro', services: [{ name: 'Care', priceType: 'variable' }], rules: perAmount() });
      const res = await call(t.app, 'post', `/api/v1/t/${b.slug}/billing/change-plan`, b.u).send({ planCode: 'starter', interval: 'month' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DOWNGRADE_EXCEEDS_USAGE');
      expect(res.body).toMatchObject({ key: 'earning_models', current: 'per_amount', allowed: ['per_visit'] });
    } finally {
      await setPerAmountFlag(false);
    }
  });

  it('refuses a downgrade below usage; schedules a downgrade at period end; prorates an upgrade', async () => {
    const biz = await trialBusiness(t, 'pro');
    for (const name of ['B2']) await call(t.app, 'post', `/api/v1/t/${biz.slug}/branches`, biz.u).send({ name });
    const refused = await call(t.app, 'post', `/api/v1/t/${biz.slug}/billing/change-plan`, biz.u).send({ planCode: 'starter', interval: 'month' });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'DOWNGRADE_EXCEEDS_USAGE', key: 'branches_limit', limit: 1, current: 2 });

    const up = await trialBusiness(t, 'starter');
    const co = await gatewayCheckout(up, { planCode: 'starter', interval: 'month' });
    await t.fake.complete(await refOf(up.tenantId, co.paymentId), 'succeeded');
    await reconcilePayments(t.billing, new Date(Date.now() + 11 * 60_000));
    const change = await call(t.app, 'post', `/api/v1/t/${up.slug}/billing/change-plan`, up.u).send({ planCode: 'pro', interval: 'month' });
    expect(change.status, JSON.stringify(change.body)).toBe(200);
    expect(change.body.effective).toBe('on_payment');
    let s = await tenantState(up.tenantId);
    const upInv = s.invoices.find((i) => i.id === change.body.invoiceId)!;
    const lines = await withTenantTx(t.handle.db, sys(up.tenantId), (tx) => tx.selectFrom('invoice_lines').selectAll().where('invoice_id', '=', upInv.id).orderBy('line_no').execute());
    expect(lines.map((l) => l.kind)).toEqual(['proration_credit', 'proration_charge']);
    expect(Number(lines[0]!.unit_price_minor)).toBeLessThan(0);
    expect(Number(lines[1]!.unit_price_minor)).toBeGreaterThan(-Number(lines[0]!.unit_price_minor));
    expect(s.subs[0]!.price_minor).toBe('29000'); // still starter until paid
    const pay = await call(t.app, 'post', `/api/v1/t/${up.slug}/billing/checkout`, up.u).set('Idempotency-Key', idemKey()).send({ method: 'gateway', invoiceId: upInv.id });
    await t.fake.complete(await refOf(up.tenantId, pay.body.paymentId), 'succeeded');
    await reconcilePayments(t.billing, new Date(Date.now() + 11 * 60_000));
    s = await tenantState(up.tenantId);
    expect(s.subs[0]!.price_minor).toBe('59000');

    const down = await call(t.app, 'post', `/api/v1/t/${up.slug}/billing/change-plan`, up.u).send({ planCode: 'starter', interval: 'year' });
    expect(down.body.effective).toBe('period_end');
    const view = await call(t.app, 'get', `/api/v1/t/${up.slug}/billing/subscription`, up.u);
    expect(view.body.subscription.pendingChange).toMatchObject({ planCode: 'starter', interval: 'year' });
    expect(view.body.usage.branches).toEqual({ current: 1, limit: 2 });
  });

  it('applies platform overrides with expiry and rejects unknown entitlement keys (A-05)', async () => {
    const adminS = await platformLogin('billing_admin');
    const biz = await trialBusiness(t, 'starter');
    const sub = (await tenantState(biz.tenantId)).subs[0]!;
    const bad = await admin(adminS, 'patch', `/subscriptions/${sub.id}`).send({ entitlementOverrides: { unknown_key: true }, reason: 'testing overrides' });
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe('ENTITLEMENT_INVALID');
    const ok1 = await admin(adminS, 'patch', `/subscriptions/${sub.id}`).send({ entitlementOverrides: { branches_limit: 3, earning_models: ['per_visit', 'per_service'] }, overridesExpireAt: new Date(Date.now() + DAY).toISOString(), reason: 'pilot partner' });
    expect(ok1.status, JSON.stringify(ok1.body)).toBe(200);
    const view = await call(t.app, 'get', `/api/v1/t/${biz.slug}/billing/subscription`, biz.u);
    expect(view.body.usage.branches.limit).toBe(3);
    expect(view.body.earningModels.allowed).toEqual(['per_visit', 'per_service']);
    clock.setOverride(new Date(Date.now() + 2 * DAY));
    const expired = await call(t.app, 'get', `/api/v1/t/${biz.slug}/billing/subscription`, biz.u);
    expect(expired.body.usage.branches.limit).toBe(1);
    const audit = (await tenantState(biz.tenantId)).audit.find((a) => a.action === 'subscription.updated_by_platform');
    expect(audit?.actor_type).toBe('platform');
  });
});

describe('refunds, credit notes, voids and platform permissions (§15.7, A-07, A-08)', () => {
  it('refund creates a credit note in the CN series and updates payment and invoice amounts', async () => {
    const adminS = await platformLogin('billing_admin');
    const biz = await trialBusiness(t, 'pro');
    const co = await gatewayCheckout(biz);
    await t.fake.complete(await refOf(biz.tenantId, co.paymentId), 'succeeded');
    await reconcilePayments(t.billing, new Date(Date.now() + 11 * 60_000));

    const partial = await admin(adminS, 'post', `/payments/${co.paymentId}/refund`).send({ amountMinor: 10_000, reason: 'goodwill gesture', method: 'manual_transfer' });
    expect(partial.status, JSON.stringify(partial.body)).toBe(201);
    expect(partial.body.creditNoteNumber).toMatch(/^CN-\d{4}-\d{6}$/);
    let s = await tenantState(biz.tenantId);
    expect(s.payments[0]!.status).toBe('partially_refunded');
    expect(s.payments[0]!.refunded_minor).toBe('10000');
    const inv = s.invoices.find((i) => i.id === co.invoiceId)!;
    expect(inv.amount_credited_minor).toBe('10000');
    const cn = s.invoices.find((i) => i.document_type === 'credit_note')!;
    expect(cn.corrects_invoice_id).toBe(co.invoiceId);
    expect(cn.total_minor).toBe('10000');
    expect(Number(cn.subtotal_minor) + Number(cn.tax_minor)).toBe(10_000);

    const tooMuch = await admin(adminS, 'post', `/payments/${co.paymentId}/refund`).send({ amountMinor: 70_000, reason: 'too much refund', method: 'manual_transfer' });
    expect(tooMuch.body.code).toBe('REFUND_EXCEEDS_AMOUNT');
    const provider = await admin(adminS, 'post', `/payments/${co.paymentId}/refund`).send({ amountMinor: 1_000, reason: 'provider refund', method: 'provider' });
    expect(provider.status, JSON.stringify(provider.body)).toBe(201);
    s = await tenantState(biz.tenantId);
    expect(s.payments[0]!.refunded_minor).toBe('11000');
    expect(s.tenant.status).toBe('active'); // refunds never change the tenant status
    expect(auditActions(s.audit).filter((a) => a === 'billing.refund_created')).toHaveLength(2);
  });

  it('voids an unpaid invoice (number kept) and refuses voiding a paid one', async () => {
    const adminS = await platformLogin('billing_admin');
    const biz = await trialBusiness(t, 'pro');
    const co = await gatewayCheckout(biz);
    const v = await admin(adminS, 'post', `/invoices/${co.invoiceId}/void`).send({ reason: 'issued by mistake' });
    expect(v.status).toBe(200);
    const s = await tenantState(biz.tenantId);
    expect(s.invoices[0]).toMatchObject({ status: 'void', void_reason: 'issued by mistake' });
    expect(s.invoices[0]!.number).toMatch(/^INV-/);
    expect(s.payments[0]!.status).toBe('failed');
    const again = await admin(adminS, 'post', `/invoices/${co.invoiceId}/void`).send({ reason: 'issued by mistake' });
    expect(again.body.code).toBe('INVOICE_NOT_OPEN');
    const detail = await admin(adminS, 'get', `/invoices/${co.invoiceId}`);
    expect(detail.body).toMatchObject({ status: 'void', lines: [expect.objectContaining({ kind: 'subscription' })] });
  });

  it('refunds need a recent TOTP re-auth; support has no billing access; plans need platform:plans', async () => {
    const support = await platformLogin('support');
    expect((await admin(support, 'get', '/payments')).status).toBe(403);
    const billingAdmin = await platformLogin('billing_admin');
    expect((await admin(billingAdmin, 'get', '/plans')).status).toBe(200); // read for A-05
    expect((await admin(billingAdmin, 'patch', '/plans/00000000-0000-7000-8000-000000000000').send({ name: 'x' })).status).toBe(403);
    expect((await admin(support, 'get', '/plans')).status).toBe(403);
    const root = await platformLogin('super_admin');
    const plans = await admin(root, 'get', '/plans');
    expect(plans.status).toBe(200);
    const starter = plans.body.items.find((x: { code: string }) => x.code === 'starter');
    expect(starter.entitlements.earning_models).toEqual(['per_visit']);
    const badEnt = await admin(root, 'put', `/plans/${starter.id}/entitlements`).send({ entitlements: { ...starter.entitlements, earning_models: ['per_hour'] } });
    expect(badEnt.body.code).toBe('ENTITLEMENT_INVALID');
    // Price changes need re-auth within 10 minutes: a fresh login counts.
    const price = await admin(root, 'patch', `/plans/${starter.id}`).send({ priceMonthlyMinor: 29000, reason: 'same price' });
    expect(price.status).toBe(200);
  });
});

describe('manual payment reports (ADR 0022)', () => {
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Tunis' });
  type Biz = Awaited<ReturnType<typeof trialBusiness>>;
  async function openInvoice(planCode = 'pro') {
    const biz = await trialBusiness(t, planCode);
    const co = await call(t.app, 'post', `/api/v1/t/${biz.slug}/billing/checkout`, biz.u).set('Idempotency-Key', idemKey()).send({ method: 'manual_transfer', planCode, interval: 'month' });
    expect(co.status, JSON.stringify(co.body)).toBe(200);
    return { biz, invoiceId: co.body.invoiceId as string, dueMinor: co.body.amountDueMinor as number };
  }
  const report = (biz: Biz, invoiceId: string, body: Record<string, unknown>) => call(t.app, 'post', `/api/v1/t/${biz.slug}/billing/invoices/${invoiceId}/payment-reports`, biz.u).send(body);
  const openInvoiceView = async (biz: Biz) => (await call(t.app, 'get', `/api/v1/t/${biz.slug}/billing/subscription`, biz.u)).body.openInvoices[0] as { report: Record<string, unknown> | null };
  const reportRow = (tenantId: string, id: string) => withTenantTx(t.handle.db, sys(tenantId), (tx) => tx.selectFrom('payment_reports').selectAll().where('id', '=', id).executeTakeFirstOrThrow());
  const ref = () => `VIR-${crypto.randomUUID().slice(0, 8)}`;

  it('owner reports a transfer and an admin confirms it', async () => {
    const adminS = await platformLogin();
    const { biz, invoiceId, dueMinor } = await openInvoice();
    const reference = ref();
    const r = await report(biz, invoiceId, { amountMinor: dueMinor, paidOn: today(), reference });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.status).toBe('waiting');
    expect((await openInvoiceView(biz)).report).toMatchObject({ status: 'waiting', reference, amountMinor: dueMinor, paidOn: today(), rejectReason: null });
    // Double click: one waiting report per invoice.
    const again = await report(biz, invoiceId, { amountMinor: dueMinor, paidOn: today(), reference });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('PAYMENT_REPORT_EXISTS');
    let s = await tenantState(biz.tenantId);
    expect(s.tenant.status).toBe('trial');
    expect(s.payments).toHaveLength(0);

    const list = await admin(adminS, 'get', '/payment-reports?status=waiting&limit=100');
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    const item = (list.body.items as { id: string; reportedBy: string }[]).find((i) => i.id === r.body.id);
    expect(item).toMatchObject({ status: 'waiting', amountMinor: dueMinor, paidOn: today(), reference, tenant: { id: biz.tenantId }, invoice: { id: invoiceId, status: 'issued', amountDueMinor: dueMinor } });
    expect(item!.reportedBy).toContain('@');
    const summary = await admin(adminS, 'get', '/payment-reports/summary');
    expect(summary.body.waiting).toBeGreaterThanOrEqual(1);

    const ok = await admin(adminS, 'post', `/payment-reports/${r.body.id}/confirm`).send({ amountMinor: dueMinor, receivedAt: new Date().toISOString(), reference });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.result).toBe('activated');
    s = await tenantState(biz.tenantId);
    expect(s.tenant.status).toBe('active');
    expect(s.payments[0]).toMatchObject({ method: 'manual_transfer', manual_reference: reference, status: 'succeeded' });
    const row = await reportRow(biz.tenantId, r.body.id as string);
    expect(row.status).toBe('confirmed');
    expect(row.payment_id).toBe(s.payments[0]!.id);
    expect(row.reviewed_by_user_id).toBeTruthy();
    expect(auditActions(s.audit)).toEqual(expect.arrayContaining(['billing.payment_reported', 'billing.payment_report_confirmed', 'billing.payment_succeeded']));
  });

  it('a confirmed amount that needs review keeps the report on the open invoice (owner is told it is being checked)', async () => {
    const adminS = await platformLogin();
    const { biz, invoiceId, dueMinor } = await openInvoice();
    const reference = ref();
    const r = await report(biz, invoiceId, { amountMinor: dueMinor, paidOn: today(), reference });
    const ok = await admin(adminS, 'post', `/payment-reports/${r.body.id}/confirm`).send({ amountMinor: dueMinor - 1000, receivedAt: new Date().toISOString(), reference });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.result).toBe('needs_review');
    expect((await openInvoiceView(biz)).report).toMatchObject({ id: r.body.id, status: 'confirmed', reference });
  });

  it('admin rejects a report and the owner can report again', async () => {
    const adminS = await platformLogin();
    const { biz, invoiceId, dueMinor } = await openInvoice();
    const reference = ref();
    const r = await report(biz, invoiceId, { amountMinor: dueMinor, paidOn: today(), reference });
    expect(r.status).toBe(201);
    expect((await admin(adminS, 'post', `/payment-reports/${r.body.id}/reject`).send({ reason: 'no' })).status).toBe(400);
    const rej = await admin(adminS, 'post', `/payment-reports/${r.body.id}/reject`).send({ reason: 'No transfer with this reference' });
    expect(rej.status, JSON.stringify(rej.body)).toBe(200);
    expect((await openInvoiceView(biz)).report).toMatchObject({ status: 'rejected', rejectReason: 'No transfer with this reference' });
    const late = await admin(adminS, 'post', `/payment-reports/${r.body.id}/confirm`).send({ amountMinor: dueMinor, receivedAt: new Date().toISOString(), reference });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('PAYMENT_REPORT_NOT_WAITING');
    const { rows } = await sql<{ data: Record<string, string> }>`select data from pgboss.job where name = 'billing.notify' and data @> ${JSON.stringify({ kind: 'payment_report_rejected', invoiceId })}::jsonb`.execute(t.handle.db);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.data.reason).toBe('No transfer with this reference');
    const again = await report(biz, invoiceId, { amountMinor: dueMinor, paidOn: today(), reference });
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    const s = await tenantState(biz.tenantId);
    expect(s.payments).toHaveLength(0);
    expect(auditActions(s.audit)).toContain('billing.payment_report_rejected');
  });

  it("refuses reports on another business's invoice or with a future date", async () => {
    const a = await openInvoice();
    const b = await openInvoice();
    const other = await report(a.biz, b.invoiceId, { amountMinor: b.dueMinor, paidOn: today(), reference: ref() });
    expect(other.status).toBe(404);
    expect(other.body.code).toBe('INVOICE_NOT_FOUND');
    const tomorrow = new Date(Date.now() + 2 * DAY).toLocaleDateString('en-CA', { timeZone: 'Africa/Tunis' });
    const future = await report(a.biz, a.invoiceId, { amountMinor: a.dueMinor, paidOn: tomorrow, reference: ref() });
    expect(future.status, JSON.stringify(future.body)).toBe(400);
    expect(future.body.field).toBe("paidOn");
    expect((await openInvoiceView(a.biz)).report).toBeNull();
  });

  it('refuses to confirm when the invoice was already paid', async () => {
    const adminS = await platformLogin();
    const { biz, invoiceId, dueMinor } = await openInvoice();
    const r = await report(biz, invoiceId, { amountMinor: dueMinor, paidOn: today(), reference: ref() });
    expect(r.status).toBe(201);
    const direct = await admin(adminS, 'post', '/payments/manual').send({ invoiceId, amountMinor: dueMinor, method: 'manual_transfer', reference: ref(), receivedAt: new Date().toISOString() });
    expect(direct.body.result).toBe('activated');
    const late = await admin(adminS, 'post', `/payment-reports/${r.body.id}/confirm`).send({ amountMinor: dueMinor, receivedAt: new Date().toISOString(), reference: ref() });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('INVOICE_NOT_OPEN');
    expect((await reportRow(biz.tenantId, r.body.id as string)).status).toBe('waiting');
    expect((await tenantState(biz.tenantId)).payments).toHaveLength(1);
  });
});

describe('grants (§5.5)', () => {
  it('lp_platform cannot write raw payment events; lp_app cannot delete billing documents', async () => {
    const c = new pg.Client({ connectionString: TEST_DB.owner });
    await c.connect();
    try {
      const priv = async (role: string, table: string, p: string) => (await c.query(`select has_table_privilege($1, $2, $3) as ok`, [role, table, p])).rows[0].ok as boolean;
      expect(await priv('lp_platform', 'payment_events', 'INSERT')).toBe(false);
      expect(await priv('lp_platform', 'payment_events', 'SELECT')).toBe(true);
      expect(await priv('lp_app', 'invoices', 'DELETE')).toBe(false);
      expect(await priv('lp_app', 'invoice_lines', 'UPDATE')).toBe(false);
      expect(await priv('lp_platform', 'payments', 'DELETE')).toBe(false);
      // Payment reports (ADR 0022): owners create, the billing team reviews; nobody deletes.
      expect(await priv('lp_app', 'payment_reports', 'SELECT, INSERT')).toBe(true);
      expect(await priv('lp_app', 'payment_reports', 'UPDATE')).toBe(false);
      expect(await priv('lp_platform', 'payment_reports', 'SELECT, UPDATE')).toBe(true);
      expect(await priv('lp_platform', 'payment_reports', 'INSERT')).toBe(false);
      expect(await priv('lp_app', 'payment_reports', 'DELETE')).toBe(false);
    } finally {
      await c.end();
    }
  });
});
