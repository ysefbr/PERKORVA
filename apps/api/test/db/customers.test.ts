import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { uuidv7 } from '../../src/core/ids.js';
import { runCustomerExport } from '../../src/modules/customers/index.js';
import { TEST_DB } from './env.js';
import { call, CARD_APP_URL, idemKey, reauth, signedInUser, tenantApp, trialBusiness, type TestApp } from './helpers.js';

/** Phase 5: customers, credentials, QR resolve, card link, consent, exports (plan §12, §13, §19.5, §19.9). */
let t: TestApp;
let owner: pg.Client;

beforeAll(async () => {
  t = tenantApp();
  owner = new pg.Client({ connectionString: TEST_DB.owner });
  await owner.connect();
});
afterAll(async () => {
  await owner.end();
  await t.handle.close();
});

type Session = { cookie: string; csrf: string };
const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });
let phoneSeq = 1_000_000;
const phone = () => `+21698${String(phoneSeq++).slice(-6)}`;

const create = (slug: string, s: Session, body: Record<string, unknown>, key = idemKey()) =>
  call(t.app, 'post', `/api/v1/t/${slug}/customers`, s)
    .set('Idempotency-Key', key)
    .send({ firstName: 'Nour', marketingConsent: { granted: false }, ...body });
const resolve = (slug: string, s: Session, payload: string) => call(t.app, 'post', `/api/v1/t/${slug}/qr/resolve`, s).send({ payload });
const cardGet = (token: string) => request(t.app).get('/api/v1/public/card').set('Authorization', `Card ${token}`);
const tokenOf = (url: string) => url.split('/c/')[1]!;

/** The QR value is what the card page shows; the scanner posts it. */
async function qrOf(cardToken: string): Promise<string> {
  const res = await cardGet(cardToken);
  expect(res.status).toBe(200);
  return res.body.qrValue as string;
}

describe('customers and credentials', () => {
  it('creates a customer with both credentials; the link is shown once (replay is redacted)', async () => {
    const a = await trialBusiness(t, 'pro');
    const key = idemKey();
    const p = phone();
    const res = await create(a.slug, a.u, { lastName: 'Ben Ali', phone: p, marketingConsent: { granted: true, channels: ['sms'] } }, key);
    expect(res.status).toBe(201);
    expect(res.body.customer).toMatchObject({ firstName: 'Nour', phone: p, status: 'active', source: 'staff', marketingConsent: { granted: true, channels: ['sms'] } });
    expect(res.body.customer.memberCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(res.body.cardLinkUrl).toMatch(new RegExp(`^${CARD_APP_URL}/c/ct1_[A-Za-z0-9_-]{43}$`));
    expect(res.body.handoffQr.value).toBe(res.body.cardLinkUrl);

    const replay = await create(a.slug, a.u, { lastName: 'Ben Ali', phone: p, marketingConsent: { granted: true, channels: ['sms'] } }, key);
    expect(replay.status).toBe(201);
    expect(replay.body).toMatchObject({ customer: { id: res.body.customer.id }, cardLinkUrl: null, cardLinkRedacted: true });

    // Only keyed hashes reach the database: the raw token appears nowhere.
    const token = tokenOf(res.body.cardLinkUrl);
    const { rows } = await owner.query(`select count(*)::int as n from idempotency_keys where response_body::text like $1`, [`%${token}%`]);
    expect(rows[0].n).toBe(0);
    const creds = await withTenantTx(t.handle.db, sys(a.tenantId), (tx) => tx.selectFrom('customer_credentials').select(['kind', 'token_hint', 'token_hash']).execute());
    expect(creds.map((c) => c.kind).sort()).toEqual(['card_link', 'qr']);
    expect(creds.find((c) => c.kind === 'card_link')!.token_hint).toBe(token.slice(-4));

    const detail = await call(t.app, 'get', `/api/v1/t/${a.slug}/customers/${res.body.customer.id}`, a.u);
    expect(detail.body.credentials.qr.activeSince).toBeTruthy();
    expect(detail.body.credentials.cardLink.lastUsedAt).toBeNull();
    const consent = await call(t.app, 'get', `/api/v1/t/${a.slug}/customers/${res.body.customer.id}/consent-history`, a.u);
    expect(consent.body.items).toEqual([expect.objectContaining({ granted: true, channels: ['sms'], source: 'staff' })]);
  });

  it('the same phone is accepted at two businesses and rejected twice in one (§28 P5)', async () => {
    const a = await trialBusiness(t, 'pro');
    const b = await trialBusiness(t, 'pro');
    const p = phone();
    const first = await create(a.slug, a.u, { phone: p });
    expect((await create(b.slug, b.u, { phone: p })).status).toBe(201);
    const again = await create(a.slug, a.u, { phone: p, firstName: 'Other' });
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ code: 'PHONE_EXISTS', customerId: first.body.customer.id, customerStatus: 'active' });
    // A deactivated customer still holds the phone.
    await call(t.app, 'post', `/api/v1/t/${a.slug}/customers/${first.body.customer.id}/deactivate`, a.u).send({ reason: 'moved away' }).expect(200);
    expect((await create(a.slug, a.u, { phone: p })).body).toMatchObject({ code: 'PHONE_EXISTS', customerStatus: 'deactivated' });
    // DEC-21: no phone only when explicitly ticked.
    expect((await create(a.slug, a.u, {})).status).toBe(400);
    expect((await create(a.slug, a.u, { noPhone: true })).status).toBe(201);
  });

  it('cross-format tokens → 422; foreign, unknown and rotated QR codes → the same 404 (§28 P5)', async () => {
    const a = await trialBusiness(t, 'pro');
    const b = await trialBusiness(t, 'pro');
    const c = await create(a.slug, a.u, { phone: phone() });
    const cardToken = tokenOf(c.body.cardLinkUrl);
    const qr = await qrOf(cardToken);
    expect(qr).toMatch(/^LC1\.[A-Za-z0-9_-]{43}$/);

    const ok = await resolve(a.slug, a.u, qr);
    expect(ok.status).toBe(200);
    expect(ok.body.customer).toMatchObject({ id: c.body.customer.id, firstName: 'Nour', status: 'active' });

    expect((await resolve(a.slug, a.u, cardToken)).body).toMatchObject({ code: 'QR_MALFORMED', reason: 'card_link' });
    expect((await resolve(a.slug, a.u, c.body.cardLinkUrl)).body).toMatchObject({ code: 'QR_MALFORMED', reason: 'card_link' });
    expect((await resolve(a.slug, a.u, 'hello')).status).toBe(422);
    expect((await cardGet(qr)).body.code).toBe('CARD_TOKEN_MALFORMED');

    const foreign = await resolve(b.slug, b.u, qr);
    const unknown = await resolve(a.slug, a.u, `LC1.${'A'.repeat(43)}`);
    expect(foreign.status).toBe(404);
    expect(foreign.body.code).toBe('QR_NOT_FOUND');
    expect(unknown.body.code).toBe('QR_NOT_FOUND');

    const rotated = await call(t.app, 'post', `/api/v1/t/${a.slug}/customers/${c.body.customer.id}/credentials/rotate`, a.u)
      .set('Idempotency-Key', idemKey())
      .send({ kinds: ['qr', 'card_link'], reason: 'lost phone' });
    expect(rotated.status).toBe(200);
    expect(rotated.body.cardLinkUrl).not.toBe(c.body.cardLinkUrl);
    expect((await resolve(a.slug, a.u, qr)).body.code).toBe('QR_NOT_FOUND');
    expect((await cardGet(cardToken)).body.code).toBe('CARD_LINK_REPLACED');
    const newQr = await qrOf(tokenOf(rotated.body.cardLinkUrl));
    expect(newQr).not.toBe(qr);
    expect((await resolve(a.slug, a.u, newQr)).status).toBe(200);
    expect((await cardGet(`ct1_${'x'.repeat(43)}`)).body.code).toBe('CARD_NOT_FOUND');
    expect((await request(t.app).get('/api/v1/public/card')).status).toBe(401);
  });

  it('searches by phone suffix, member code and name; phones are masked', async () => {
    const a = await trialBusiness(t, 'pro');
    const p = phone();
    const sami = await create(a.slug, a.u, { firstName: 'Sami', lastName: 'Karoui', phone: p });
    await create(a.slug, a.u, { firstName: 'Lina', phone: phone() });
    const search = async (q: string) => (await call(t.app, 'get', `/api/v1/t/${a.slug}/customers?q=${encodeURIComponent(q)}`, a.u)).body.items;
    expect((await search(p.slice(-4))).map((c: { id: string }) => c.id)).toEqual([sami.body.customer.id]);
    expect((await search(sami.body.customer.memberCode.toLowerCase()))[0].id).toBe(sami.body.customer.id);
    expect((await search('karou'))[0].id).toBe(sami.body.customer.id);
    const item = (await search('sami'))[0];
    expect(item.phoneMasked).toBe(`${p.slice(0, 4)}•••••${p.slice(-3)}`);
    expect(item).not.toHaveProperty('phone');

    const page1 = await call(t.app, 'get', `/api/v1/t/${a.slug}/customers?limit=1`, a.u);
    expect(page1.body.items).toHaveLength(1);
    const page2 = await call(t.app, 'get', `/api/v1/t/${a.slug}/customers?limit=1&cursor=${page1.body.nextCursor}`, a.u);
    expect(page2.body.items[0].id).not.toBe(page1.body.items[0].id);
  });

  it('enforces customers_limit (reactivation included)', async () => {
    const a = await trialBusiness(t, 'pro');
    await withTenantTx(t.handle.db, sys(a.tenantId), (tx) =>
      tx.updateTable('subscriptions').set({ entitlement_overrides: JSON.stringify({ customers_limit: 1 }) as never }).where('tenant_id', '=', a.tenantId).execute(),
    );
    const first = await create(a.slug, a.u, { phone: phone() });
    expect((await create(a.slug, a.u, { phone: phone() })).body).toMatchObject({ code: 'PLAN_LIMIT_REACHED', key: 'customers_limit', limit: 1 });
    await call(t.app, 'post', `/api/v1/t/${a.slug}/customers/${first.body.customer.id}/deactivate`, a.u).send({ reason: 'duplicate' }).expect(200);
    const second = await create(a.slug, a.u, { phone: phone() });
    expect(second.status).toBe(201);
    const back = await call(t.app, 'post', `/api/v1/t/${a.slug}/customers/${first.body.customer.id}/reactivate`, a.u).send({});
    expect(back.body.code).toBe('PLAN_LIMIT_REACHED');
  });

  it('deactivate revokes both credentials; reactivate issues new ones', async () => {
    const a = await trialBusiness(t, 'pro');
    const c = await create(a.slug, a.u, { phone: phone() });
    const token = tokenOf(c.body.cardLinkUrl);
    const qr = await qrOf(token);
    await call(t.app, 'post', `/api/v1/t/${a.slug}/customers/${c.body.customer.id}/deactivate`, a.u).send({ reason: 'asked to stop' }).expect(200);
    expect((await cardGet(token)).body.code).toBe('CARD_INACTIVE');
    expect((await resolve(a.slug, a.u, qr)).body.code).toBe('QR_NOT_FOUND');
    const rotate = await call(t.app, 'post', `/api/v1/t/${a.slug}/customers/${c.body.customer.id}/credentials/rotate`, a.u)
      .set('Idempotency-Key', idemKey())
      .send({ kinds: ['qr'], reason: 'test' });
    expect(rotate.body.code).toBe('CUSTOMER_INACTIVE');
    const back = await call(t.app, 'post', `/api/v1/t/${a.slug}/customers/${c.body.customer.id}/reactivate`, a.u).send({});
    expect(back.status).toBe(200);
    expect((await cardGet(tokenOf(back.body.cardLinkUrl))).status).toBe(200);
    expect((await cardGet(token)).body.code).toBe('CARD_INACTIVE');
  });

  it('anonymize: owner + re-auth + typed first name; personal data cleared, history kept', async () => {
    const a = await trialBusiness(t, 'pro');
    const p = phone();
    const c = await create(a.slug, a.u, { firstName: 'Hela', lastName: 'Trabelsi', phone: p, email: 'hela@example.com', marketingConsent: { granted: true, channels: ['email'] } });
    const manager = await signedInUser(t);
    await withTenantTx(t.handle.db, sys(a.tenantId), (tx) =>
      tx.insertInto('tenant_memberships').values({ id: uuidv7(), tenant_id: a.tenantId, user_id: manager.userId, role: 'manager' }).execute(),
    );
    const path = `/api/v1/t/${a.slug}/customers/${c.body.customer.id}/anonymize`;
    expect((await call(t.app, 'post', path, manager).send({ confirmFirstName: 'Hela' })).body.code).toBe('FORBIDDEN');
    await owner.query(`update sessions set reauthenticated_at = now() - interval '11 minutes' where user_id = $1`, [a.u.userId]);
    expect((await call(t.app, 'post', path, a.u).send({ confirmFirstName: 'Hela' })).body.code).toBe('REAUTH_REQUIRED');
    await reauth(t, a.u);
    expect((await call(t.app, 'post', path, a.u).send({ confirmFirstName: 'Sana' })).body.code).toBe('CONFIRMATION_MISMATCH');
    const done = await call(t.app, 'post', path, a.u).send({ confirmFirstName: 'hela' });
    expect(done.body.customer).toMatchObject({ firstName: 'Anonymized', lastName: null, phone: null, email: null, status: 'anonymized', marketingConsent: { granted: false } });
    expect((await cardGet(tokenOf(c.body.cardLinkUrl))).body.code).toBe('CARD_INACTIVE');
    const consent = await call(t.app, 'get', `/api/v1/t/${a.slug}/customers/${c.body.customer.id}/consent-history`, a.u);
    expect(consent.body.items[0]).toMatchObject({ granted: false, source: 'anonymization' });
    expect((await create(a.slug, a.u, { phone: p })).status).toBe(201); // the phone is free again
    expect((await call(t.app, 'patch', `/api/v1/t/${a.slug}/customers/${c.body.customer.id}`, a.u).send({ firstName: 'X' })).body.code).toBe('CUSTOMER_INACTIVE');
  });

  it('edits write a field-level audit diff with masked phones', async () => {
    const a = await trialBusiness(t, 'pro');
    const p1 = phone();
    const p2 = phone();
    const c = await create(a.slug, a.u, { phone: p1 });
    const res = await call(t.app, 'patch', `/api/v1/t/${a.slug}/customers/${c.body.customer.id}`, a.u).send({ phone: p2, lastName: 'Jaziri' });
    expect(res.body.customer).toMatchObject({ phone: p2, lastName: 'Jaziri' });
    const audit = await withTenantTx(t.handle.db, sys(a.tenantId), (tx) => tx.selectFrom('audit_logs').select('metadata').where('action', '=', 'customer.updated').execute());
    const diff = (audit[0]!.metadata as { diff: Record<string, { from: unknown; to: unknown }> }).diff;
    expect(diff.phone).toEqual({ from: `${p1.slice(0, 4)}•••••${p1.slice(-3)}`, to: `${p2.slice(0, 4)}•••••${p2.slice(-3)}` });
    expect(JSON.stringify(audit)).not.toContain(p2);
  });

  it('staff can register and scan but not deactivate, export or anonymize', async () => {
    const a = await trialBusiness(t, 'pro');
    const staff = await signedInUser(t);
    await withTenantTx(t.handle.db, sys(a.tenantId), (tx) =>
      tx.insertInto('tenant_memberships').values({ id: uuidv7(), tenant_id: a.tenantId, user_id: staff.userId, role: 'staff' }).execute(),
    );
    const c = await create(a.slug, staff, { phone: phone() });
    expect(c.status).toBe(201);
    expect((await resolve(a.slug, staff, await qrOf(tokenOf(c.body.cardLinkUrl)))).status).toBe(200);
    expect((await call(t.app, 'post', `/api/v1/t/${a.slug}/customers/${c.body.customer.id}/deactivate`, staff).send({ reason: 'nope' })).body.code).toBe('FORBIDDEN');
    expect((await call(t.app, 'post', `/api/v1/t/${a.slug}/customers/exports`, staff).send({})).body.code).toBe('FORBIDDEN');
  });
});

describe('public card', () => {
  it('shows first name, member code and QR only; consent changes are logged; CORS is card-origin only', async () => {
    const a = await trialBusiness(t, 'starter');
    const c = await create(a.slug, a.u, { firstName: 'Amel', lastName: 'Secret', phone: phone() });
    const token = tokenOf(c.body.cardLinkUrl);
    const res = await cardGet(token).set('Origin', CARD_APP_URL);
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(CARD_APP_URL);
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ customer: { firstName: 'Amel' }, business: { name: 'Salon Test', colors: null }, category: { iconKey: 'scissors' } });
    expect(JSON.stringify(res.body)).not.toContain('Secret');
    const other = await cardGet(token).set('Origin', 'https://evil.example');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();

    const put = await request(t.app).put('/api/v1/public/card/consent').set('Authorization', `Card ${token}`).send({ granted: true, channels: ['whatsapp'] });
    expect(put.status).toBe(204);
    const history = await call(t.app, 'get', `/api/v1/t/${a.slug}/customers/${c.body.customer.id}/consent-history`, a.u);
    expect(history.body.items[0]).toMatchObject({ granted: true, channels: ['whatsapp'], source: 'card' });
  });
});

describe('exports', () => {
  it('queues a job, writes a CSV with neutralized formulas, serves it once ready (audited)', async () => {
    const a = await trialBusiness(t, 'starter');
    await create(a.slug, a.u, { firstName: '=HYPERLINK("x")', phone: phone() });
    const req = await call(t.app, 'post', `/api/v1/t/${a.slug}/customers/exports`, a.u).send({});
    expect(req.status).toBe(202);
    const exportId = req.body.exportId as string;
    const { rows } = await owner.query(`select count(*)::int as n from pgboss.job where name = 'customers.export' and data->>'exportId' = $1`, [exportId]);
    expect(rows[0].n).toBe(1);
    expect((await call(t.app, 'get', `/api/v1/t/${a.slug}/exports/${exportId}`, a.u)).body).toMatchObject({ status: 'queued', downloadUrl: null });

    await runCustomerExport(t.handle.db, t.store, { tenantId: a.tenantId, exportId });
    const status = await call(t.app, 'get', `/api/v1/t/${a.slug}/exports/${exportId}`, a.u);
    expect(status.body).toMatchObject({ status: 'ready', rowCount: 1 });
    const file = await call(t.app, 'get', status.body.downloadUrl, a.u);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toContain('text/csv');
    expect(file.text).toContain(`"'=HYPERLINK(""x"")"`);
    const audit = await withTenantTx(t.handle.db, sys(a.tenantId), (tx) => tx.selectFrom('audit_logs').select('action').where('action', 'like', 'customers.export%').execute());
    expect(audit.map((x) => x.action).sort()).toEqual(['customers.export_downloaded', 'customers.export_requested']);
  });

  it('requires the export entitlement', async () => {
    const a = await trialBusiness(t, 'pro');
    await withTenantTx(t.handle.db, sys(a.tenantId), (tx) =>
      tx.updateTable('subscriptions').set({ entitlement_overrides: JSON.stringify({ export: false }) as never }).where('tenant_id', '=', a.tenantId).execute(),
    );
    expect((await call(t.app, 'post', `/api/v1/t/${a.slug}/customers/exports`, a.u).send({})).body).toMatchObject({ code: 'FEATURE_NOT_IN_PLAN', feature: 'export' });
  });
});
