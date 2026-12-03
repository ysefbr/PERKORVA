import pg from 'pg';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { deriveQrToken } from '../../src/core/crypto/tokens.js';
import { setHealth } from '../../src/modules/wallet/deps.js';
import { issuePass, issueTicket } from '../../src/modules/wallet/passes.service.js';
import { FakeWalletProvider } from '../../src/modules/wallet/providers/fake-provider.js';
import { certCheck, customerChanged, reconcileTenant, runPassJob, tenantChanged, WalletRetryError } from '../../src/modules/wallet/wallet-update.service.js';
import { TEST_DB } from './env.js';
import { adminCall, API_URL, call, CARD_APP_URL, idemKey, platformAdmin, platformApp, tenantApp, TOKEN_KEYS, uniquePhone, WALLET_TICKET_KEY, type TestApp } from './helpers.js';
import { loyaltyBusiness, perVisit, visit, type Biz } from './loyalty-helpers.js';

/** Phase 11 wallet foundation with fake providers (plan §18.2 build order, §26.8 update pipeline, health). */
let t: TestApp;
let apple: FakeWalletProvider;
let google: FakeWalletProvider;
const CARD_ORIGIN = new URL(CARD_APP_URL).origin;
const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });

async function setFlags(appleOn: boolean, googleOn: boolean) {
  const c = new pg.Client({ connectionString: TEST_DB.platform });
  await c.connect();
  await c.query(`update platform_settings set value = $1::jsonb where key = 'wallet.apple.enabled'`, [JSON.stringify(appleOn)]);
  await c.query(`update platform_settings set value = $1::jsonb where key = 'wallet.google.enabled'`, [JSON.stringify(googleOn)]);
  await c.end();
}

/** Health rows are only ever upserted by the app role; tests clear them as the owner. */
async function clearHealth() {
  const c = new pg.Client({ connectionString: TEST_DB.owner });
  await c.connect();
  await c.query('delete from wallet_provider_health');
  await c.end();
}

beforeAll(async () => {
  apple = new FakeWalletProvider('apple');
  google = new FakeWalletProvider('google');
  t = tenantApp({ walletProviders: { apple, google } });
  await setFlags(true, true);
});
afterAll(async () => {
  await setFlags(false, false);
  await clearHealth();
  await t.handle.close();
});
beforeEach(async () => {
  apple.calls.length = 0;
  google.calls.length = 0;
  apple.availability = { ok: true };
  await clearHealth();
});

async function customerWithCard(b: Biz, firstName = 'Sami') {
  const res = await call(t.app, 'post', `/api/v1/t/${b.slug}/customers`, b.u).set('Idempotency-Key', idemKey()).send({ firstName, phone: uniquePhone(), marketingConsent: { granted: false } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { id: res.body.customer.id as string, token: (res.body.cardLinkUrl as string).split('/c/')[1]! };
}
const card = (token: string) => request(t.app).get('/api/v1/public/card?locale=en').set('Origin', CARD_ORIGIN).set('Authorization', `Card ${token}`);
const cardPost = (token: string, path: string) => request(t.app).post(`/api/v1/public/card${path}`).set('Origin', CARD_ORIGIN).set('Authorization', `Card ${token}`).send({});
const passesOf = (tenantId: string, customerId: string) =>
  withTenantTx(t.handle.db, sys(tenantId), (tx) => tx.selectFrom('wallet_passes').selectAll().where('tenant_id', '=', tenantId).where('customer_id', '=', customerId).orderBy('created_at').execute());
const logsOf = (tenantId: string, passId: string) =>
  withTenantTx(t.handle.db, sys(tenantId), (tx) => tx.selectFrom('wallet_update_logs').selectAll().where('tenant_id', '=', tenantId).where('pass_id', '=', passId).orderBy('created_at').execute());
async function queued(name: string, filter: Record<string, string>) {
  const { rows } = await sql<{ id: string; data: Record<string, string>; singleton_key: string | null; start_after: Date }>`
    select id, data, singleton_key, start_after from pgboss.job where name = ${name} and state = 'created' and data @> ${JSON.stringify(filter)}::jsonb`.execute(t.handle.db);
  return rows;
}
async function drop(name: string, filter: Record<string, string>) {
  await sql`delete from pgboss.job where name = ${name} and state = 'created' and data @> ${JSON.stringify(filter)}::jsonb`.execute(t.handle.db);
}
const walletBiz = (plan = 'pro') => loyaltyBusiness(t, { plan, rules: perVisit({ requiredPoints: 8 }) });

async function applePass(b: Biz, c: { id: string; token: string }) {
  const ticket = await cardPost(c.token, '/wallet/apple/ticket');
  expect(ticket.status, JSON.stringify(ticket.body)).toBe(200);
  const res = await request(t.app).get(new URL(ticket.body.downloadUrl).pathname);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (await passesOf(b.tenantId, c.id)).find((p) => p.provider === 'apple' && p.status === 'active')!;
}

describe('wallet buttons and access (§18.1)', () => {
  it('needs the platform flag, the plan feature and a healthy provider', async () => {
    const b = await walletBiz();
    const c = await customerWithCard(b);
    expect((await card(c.token)).body.wallet).toEqual({ apple: true, google: true });

    await setFlags(false, true);
    expect((await card(c.token)).body.wallet).toEqual({ apple: false, google: true });
    expect((await cardPost(c.token, '/wallet/apple/ticket')).body.code).toBe('WALLET_UNAVAILABLE');
    await setFlags(true, true);

    // Starter has neither wallet (seeded plans, §15.1).
    const s = await walletBiz('starter');
    const sc = await customerWithCard(s);
    expect((await card(sc.token)).body.wallet).toEqual({ apple: false, google: false });
    const denied = await cardPost(sc.token, '/wallet/apple/ticket');
    expect([denied.status, denied.body.code]).toEqual([402, 'FEATURE_NOT_IN_PLAN']);

    // §18.8: credential failure → degraded → buttons hidden; recovery shows them again.
    await setHealth(t.handle.db, 'google', 'degraded', { detail: '403 from Google' });
    expect((await card(c.token)).body.wallet).toEqual({ apple: true, google: false });
    const g = await cardPost(c.token, '/wallet/google');
    expect([g.status, g.body.code]).toEqual([503, 'WALLET_UNAVAILABLE']);
    await setHealth(t.handle.db, 'google', 'ok');
    expect((await card(c.token)).body.wallet).toEqual({ apple: true, google: true });

    // §26.8 health: an expired certificate hides the button and refuses downloads.
    apple.availability = { ok: false, reason: 'certificate_expired' };
    expect((await card(c.token)).body.wallet.apple).toBe(false);
    const ticket = issueTicket(WALLET_TICKET_KEY, (await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('customer_credentials').select('id').where('customer_id', '=', c.id).where('kind', '=', 'card_link').where('status', '=', 'active').executeTakeFirstOrThrow())).id);
    const dl = await request(t.app).get(`/api/v1/public/wallet/apple/download/${ticket}`);
    expect([dl.status, dl.body.code]).toEqual([503, 'WALLET_UNAVAILABLE']);
  });
});

describe('adding a pass (C-06, §4.4, §18.5)', () => {
  it('Apple: ticket → download; one active pass reused; expired and forged tickets refused', async () => {
    const b = await walletBiz();
    const c = await customerWithCard(b);
    const ticket = await cardPost(c.token, '/wallet/apple/ticket');
    expect(ticket.body.downloadUrl).toMatch(new RegExp(`^${API_URL}/api/v1/public/wallet/apple/download/[A-Za-z0-9_-]+$`));
    expect(ticket.body.downloadUrl).not.toContain(c.token); // no card token in any URL
    const res = await request(t.app).get(new URL(ticket.body.downloadUrl).pathname);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/vnd.apple.pkpass');
    expect(res.headers['cache-control']).toBe('no-store');
    const [pass] = await passesOf(b.tenantId, c.id);
    expect(pass).toMatchObject({ provider: 'apple', status: 'active', content_version: '1', delivered_version: '1', auth_key_version: 1 });
    expect(pass!.serial_number).not.toContain(c.id);
    expect(apple.calls.find((x) => x.op === 'create')?.content).toMatchObject({ customer: { firstName: 'Sami' }, progress: { earned: 0, required: 8, display: 'dots' }, state: 'active' });

    const again = await cardPost(c.token, '/wallet/apple/ticket');
    expect((await request(t.app).get(new URL(again.body.downloadUrl).pathname)).status).toBe(200);
    expect(await passesOf(b.tenantId, c.id)).toHaveLength(1);

    const credId = (await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('customer_credentials').select('id').where('customer_id', '=', c.id).where('kind', '=', 'card_link').executeTakeFirstOrThrow())).id;
    const expired = issueTicket(WALLET_TICKET_KEY, credId, new Date(Date.now() - 120_000));
    const e = await request(t.app).get(`/api/v1/public/wallet/apple/download/${expired}`);
    expect([e.status, e.body.code]).toEqual([410, 'WALLET_TICKET_EXPIRED']);
    const forged = issueTicket(Buffer.alloc(32, 1), credId);
    expect((await request(t.app).get(`/api/v1/public/wallet/apple/download/${forged}`)).status).toBe(404);
  });

  it('Google: class ensured, object inserted, save link returned', async () => {
    const b = await walletBiz();
    const c = await customerWithCard(b);
    const res = await cardPost(c.token, '/wallet/google');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.saveUrl).toMatch(/^https:\/\/pay\.google\.com\/gp\/v\/save\//);
    expect(google.calls.map((x) => x.op)).toEqual(['ensure', 'create']);
    const [pass] = await passesOf(b.tenantId, c.id);
    expect(pass).toMatchObject({ provider: 'google', delivered_version: '1' });
    expect(pass!.external_object_id).toContain('.pass_');
    const objects = await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('wallet_provider_objects').selectAll().where('tenant_id', '=', b.tenantId).execute());
    expect(objects).toHaveLength(1);
    expect(objects[0]).toMatchObject({ provider: 'google', object_type: 'loyalty_class', delivered_version: '1' });
  });
});

describe('update pipeline (§18.7, §26.8)', () => {
  it('visit → customer_changed → sync of current content; unchanged hash queues nothing; stale job skipped; QR rotation delivers the new barcode', async () => {
    const b = await walletBiz();
    const c = await customerWithCard(b);
    const pass = await applePass(b, c);
    apple.calls.length = 0;

    expect(await customerChanged(t.wallet, { tenantId: b.tenantId, customerId: c.id })).toEqual({ changed: 0 });
    expect(await queued('wallet.apple.sync', { passId: pass.id })).toHaveLength(0);

    await visit(t, b, c.id);
    const signal = await queued('wallet.customer_changed', { customerId: c.id });
    expect(signal).toHaveLength(1);
    expect(signal[0]!.singleton_key).toBe(`${b.tenantId}:${c.id}`);
    await visit(t, b, c.id); // a burst collapses into the one queued job (short policy)
    expect(await queued('wallet.customer_changed', { customerId: c.id })).toHaveLength(1);
    await drop('wallet.customer_changed', { customerId: c.id });

    expect(await customerChanged(t.wallet, { tenantId: b.tenantId, customerId: c.id })).toEqual({ changed: 1 });
    expect((await passesOf(b.tenantId, c.id))[0]).toMatchObject({ content_version: '2', delivered_version: '1' });
    expect(await queued('wallet.apple.sync', { passId: pass.id })).toHaveLength(1);

    expect(await runPassJob(t.wallet, { tenantId: b.tenantId, passId: pass.id }, { trigger: 'wallet.apple.sync' })).toBe('success');
    expect(apple.calls.at(-1)).toMatchObject({ op: 'sync', content: { progress: { earned: 2, required: 8 } } });
    expect((await passesOf(b.tenantId, c.id))[0]).toMatchObject({ content_version: '2', delivered_version: '2', sync_lease_until: null, consecutive_failures: 0 });
    // A late duplicate never sends older data: nothing to deliver.
    expect(await runPassJob(t.wallet, { tenantId: b.tenantId, passId: pass.id }, { trigger: 'wallet.apple.sync' })).toBe('skipped_stale');
    expect((await logsOf(b.tenantId, pass.id)).map((l) => l.outcome)).toEqual(['success', 'success', 'skipped_stale']);
    await drop('wallet.apple.sync', { passId: pass.id });

    const before = apple.calls.at(-1)!.content.qrValue;
    const rot = await call(t.app, 'post', `/api/v1/t/${b.slug}/customers/${c.id}/credentials/rotate`, b.u).set('Idempotency-Key', idemKey()).send({ kinds: ['qr'], reason: 'lost phone' });
    expect(rot.status, JSON.stringify(rot.body)).toBe(200);
    expect(await queued('wallet.customer_changed', { customerId: c.id })).toHaveLength(1);
    await drop('wallet.customer_changed', { customerId: c.id });
    expect(await customerChanged(t.wallet, { tenantId: b.tenantId, customerId: c.id })).toEqual({ changed: 1 });
    expect(await runPassJob(t.wallet, { tenantId: b.tenantId, passId: pass.id }, { trigger: 'wallet.apple.sync' })).toBe('success');
    const newQr = await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('customer_credentials').select(['id', 'derivation_key_version']).where('customer_id', '=', c.id).where('kind', '=', 'qr').where('status', '=', 'active').executeTakeFirstOrThrow());
    expect(apple.calls.at(-1)!.content.qrValue).toBe(deriveQrToken(TOKEN_KEYS, newQr.id));
    expect(apple.calls.at(-1)!.content.qrValue).not.toBe(before);
    await drop('wallet.apple.sync', { passId: pass.id });
  });

  it('lease held → requeued; transient failure → retry; last attempt and permanent failure → dead letter; credentials → degraded', async () => {
    const b = await walletBiz();
    const c = await customerWithCard(b);
    const pass = await applePass(b, c);
    const bump = () =>
      withTenantTx(t.handle.db, sys(b.tenantId), (tx) =>
        tx.updateTable('wallet_passes').set({ content_version: sql`content_version + 1`, last_updated_at: sql`clock_timestamp()` }).where('id', '=', pass.id).execute(),
      );
    const job = { tenantId: b.tenantId, passId: pass.id };
    await bump();
    await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.updateTable('wallet_passes').set({ sync_lease_until: sql`now() + interval '60 seconds'` }).where('id', '=', pass.id).execute());
    expect(await runPassJob(t.wallet, job, { trigger: 't' })).toBe('requeued');
    const re = await queued('wallet.apple.sync', { passId: pass.id });
    expect(re).toHaveLength(1);
    expect(re[0]!.start_after.getTime()).toBeGreaterThan(Date.now() + 5_000);
    await drop('wallet.apple.sync', { passId: pass.id });
    await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.updateTable('wallet_passes').set({ sync_lease_until: null }).where('id', '=', pass.id).execute());

    apple.script({ outcome: 'retry', httpStatus: 503, error: 'APNs 503' });
    await expect(runPassJob(t.wallet, job, { trigger: 't' })).rejects.toBeInstanceOf(WalletRetryError);
    expect((await passesOf(b.tenantId, c.id))[0]).toMatchObject({ consecutive_failures: 1, last_error: 'APNs 503', sync_lease_until: null });

    apple.script({ outcome: 'retry', httpStatus: 429, error: 'APNs 429' });
    await expect(runPassJob(t.wallet, job, { trigger: 't', final: true })).rejects.toBeInstanceOf(WalletRetryError);
    expect((await logsOf(b.tenantId, pass.id)).at(-1)).toMatchObject({ outcome: 'dead_letter', http_status: 429 });

    apple.script({ outcome: 'permanent_failure', httpStatus: 400, error: 'APNs: BadTopic' });
    expect(await runPassJob(t.wallet, job, { trigger: 't' })).toBe('dead_letter');
    const dlq = await queued('wallet.dead_letter', { passId: pass.id });
    expect(dlq).toHaveLength(1);
    expect(dlq[0]!.data).toMatchObject({ queue: 'wallet.apple.sync', tenantId: b.tenantId, error: 'APNs: BadTopic' });

    apple.script({ outcome: 'retry', httpStatus: 403, error: 'APNs refused the certificate', credentials: true });
    await expect(runPassJob(t.wallet, job, { trigger: 't' })).rejects.toBeInstanceOf(WalletRetryError);
    expect((await t.handle.db.selectFrom('wallet_provider_health').selectAll().where('provider', '=', 'apple').executeTakeFirstOrThrow()).status).toBe('degraded');
    expect((await card(c.token)).body.wallet.apple).toBe(false);
    expect(await runPassJob(t.wallet, job, { trigger: 't' })).toBe('success'); // recovery
    expect((await t.handle.db.selectFrom('wallet_provider_health').selectAll().where('provider', '=', 'apple').executeTakeFirstOrThrow()).status).toBe('ok');
    expect((await passesOf(b.tenantId, c.id))[0]).toMatchObject({ consecutive_failures: 0, last_error: null });
    await drop('wallet.dead_letter', { passId: pass.id });
  });

  it('expired certificate pauses syncs without dead-lettering', async () => {
    const b = await walletBiz();
    const c = await customerWithCard(b);
    const pass = await applePass(b, c);
    await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.updateTable('wallet_passes').set({ content_version: sql`content_version + 1` }).where('id', '=', pass.id).execute());
    apple.availability = { ok: false, reason: 'certificate_expired' };
    expect(await runPassJob(t.wallet, { tenantId: b.tenantId, passId: pass.id }, { trigger: 't' })).toBe('paused');
    expect((await logsOf(b.tenantId, pass.id)).at(-1)).toMatchObject({ outcome: 'retry', error: 'provider certificate_expired' });
    expect((await passesOf(b.tenantId, c.id))[0]).toMatchObject({ sync_lease_until: null, delivered_version: '1', content_version: '2' });
  });
});

describe('revocation (§18.5)', () => {
  it('deactivation revokes the pass and invalidates it (voided, no QR); a reactivated customer adds a new pass', async () => {
    const b = await walletBiz();
    const c = await customerWithCard(b);
    const pass = await applePass(b, c);
    const res = await call(t.app, 'post', `/api/v1/t/${b.slug}/customers/${c.id}/deactivate`, b.u).send({ reason: 'moved away' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const [revoked] = await passesOf(b.tenantId, c.id);
    expect(revoked).toMatchObject({ status: 'revoked', revoked_reason: 'customer_deactivated', content_version: '2' });
    expect(await queued('wallet.invalidate', { passId: pass.id })).toHaveLength(1);
    await drop('wallet.invalidate', { passId: pass.id });
    expect(await runPassJob(t.wallet, { tenantId: b.tenantId, passId: pass.id }, { trigger: 'wallet.invalidate' })).toBe('success');
    expect(apple.calls.at(-1)).toMatchObject({ op: 'invalidate', content: { state: 'voided', qrValue: null, progress: null } });
    // A revoked pass is never re-activated (DB guard).
    await expect(withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.updateTable('wallet_passes').set({ status: 'active', revoked_at: null, revoked_reason: null }).where('id', '=', pass.id).execute())).rejects.toThrow(/cannot be re-activated/);

    const re = await call(t.app, 'post', `/api/v1/t/${b.slug}/customers/${c.id}/reactivate`, b.u).send({});
    expect(re.status, JSON.stringify(re.body)).toBe(200);
    const token = (re.body.cardLinkUrl as string).split('/c/')[1]!;
    const again = await applePass(b, { id: c.id, token });
    expect(again.id).not.toBe(pass.id);
    expect(again.serial_number).not.toBe(pass.serial_number);
    expect((await passesOf(b.tenantId, c.id)).map((p) => p.status)).toEqual(['revoked', 'active']);
  });
});

describe('tenant-wide changes (§18.5, §18.8)', () => {
  it('a name change re-syncs every pass in batches, spread per provider; Google class re-synced', async () => {
    const b = await walletBiz();
    const customers = [await customerWithCard(b, 'A'), await customerWithCard(b, 'B'), await customerWithCard(b, 'C')];
    for (const c of customers) {
      expect((await issuePass(t.wallet, { tenantId: b.tenantId, customerId: c.id }, 'apple')).kind).toBe('ok');
      expect((await issuePass(t.wallet, { tenantId: b.tenantId, customerId: c.id }, 'google')).kind).toBe('ok');
    }
    const patch = await call(t.app, 'patch', `/api/v1/t/${b.slug}`, b.u).send({ name: 'Atlas Car Care Renamed' });
    expect(patch.status, JSON.stringify(patch.body)).toBe(200);
    expect(await queued('wallet.tenant_changed', { tenantId: b.tenantId })).toHaveLength(1);
    await drop('wallet.tenant_changed', { tenantId: b.tenantId });

    const r = await tenantChanged(t.wallet, { tenantId: b.tenantId }, { batch: 4, ratePerSecond: 2 });
    expect(r).toEqual({ changed: 6, revoked: 0, batches: 2 });
    expect(await queued('wallet.google.class_sync', { tenantId: b.tenantId })).toHaveLength(1);
    const syncs = [...(await queued('wallet.apple.sync', { tenantId: b.tenantId })), ...(await queued('wallet.google.sync', { tenantId: b.tenantId }))];
    expect(syncs).toHaveLength(6);
    // 2 per second per provider: the third pass of each provider starts at least a second later.
    const spreadMs = Math.max(...syncs.map((s) => s.start_after.getTime())) - Math.min(...syncs.map((s) => s.start_after.getTime()));
    expect(spreadMs).toBeGreaterThanOrEqual(900);
    expect(await tenantChanged(t.wallet, { tenantId: b.tenantId })).toMatchObject({ changed: 0 }); // hashes now current
    for (const n of ['wallet.apple.sync', 'wallet.google.sync', 'wallet.google.class_sync']) await drop(n, { tenantId: b.tenantId });
  });

  it('an archived tenant has every pass revoked and invalidated', async () => {
    const b = await walletBiz();
    const c = await customerWithCard(b);
    await issuePass(t.wallet, { tenantId: b.tenantId, customerId: c.id }, 'apple');
    await issuePass(t.wallet, { tenantId: b.tenantId, customerId: c.id }, 'google');
    const pc = new pg.Client({ connectionString: TEST_DB.platform });
    await pc.connect();
    await pc.query(`update tenants set status = 'archived', archived_at = now(), cancelled_at = coalesce(cancelled_at, now()) where id = $1`, [b.tenantId]);
    await pc.end();
    expect(await tenantChanged(t.wallet, { tenantId: b.tenantId })).toMatchObject({ revoked: 2 });
    expect((await passesOf(b.tenantId, c.id)).map((p) => [p.status, p.revoked_reason])).toEqual([
      ['revoked', 'tenant_archived'],
      ['revoked', 'tenant_archived'],
    ]);
    expect(await queued('wallet.invalidate', { tenantId: b.tenantId })).toHaveLength(2);
    await drop('wallet.invalidate', { tenantId: b.tenantId });
  });
});

describe('reconciliation and health (§18.12)', () => {
  it('re-queues undelivered passes older than an hour, clears expired leases and revokes passes of inactive customers', async () => {
    const b = await walletBiz();
    const c1 = await customerWithCard(b);
    const c2 = await customerWithCard(b);
    expect((await issuePass(t.wallet, { tenantId: b.tenantId, customerId: c1.id }, 'apple')).kind).toBe('ok');
    const p1 = (await passesOf(b.tenantId, c1.id))[0];
    await issuePass(t.wallet, { tenantId: b.tenantId, customerId: c2.id }, 'google');
    await withTenantTx(t.handle.db, sys(b.tenantId), async (tx) => {
      await tx.updateTable('wallet_passes').set({ content_version: sql`content_version + 1`, last_updated_at: sql`now() - interval '2 hours'`, sync_lease_until: sql`now() - interval '1 minute'` }).where('id', '=', p1!.id).execute();
      // A deactivation that bypassed the service (e.g. a data fix) is caught here.
      await tx.updateTable('customers').set({ status: 'deactivated', deactivated_at: sql`now()`, deactivation_reason: 'data fix' }).where('id', '=', c2.id).execute();
    });
    expect(await reconcileTenant(t.wallet, b.tenantId)).toEqual({ requeued: 2, leasesCleared: 1, revoked: 1 });
    expect(await queued('wallet.apple.sync', { passId: p1!.id })).toHaveLength(1);
    expect(await queued('wallet.invalidate', { tenantId: b.tenantId })).toHaveLength(1);
    expect((await passesOf(b.tenantId, c2.id))[0]).toMatchObject({ status: 'revoked', revoked_reason: 'customer_deactivated' });
    for (const n of ['wallet.apple.sync', 'wallet.invalidate']) await drop(n, { tenantId: b.tenantId });
  });

  it('certificate check writes health rows (expiry, not configured)', async () => {
    apple.expiresAt = new Date(Date.now() + 20 * 86_400_000 + 3_600_000);
    const r = await certCheck({ ...t.wallet, providers: { apple } });
    expect(r.apple).toMatchObject({ status: 'ok', daysLeft: 20 });
    expect(r.google).toEqual({ status: 'not_configured' });
    const rows = await t.handle.db.selectFrom('wallet_provider_health').selectAll().orderBy('provider').execute();
    expect(rows.map((x) => [x.provider, x.status])).toEqual([
      ['apple', 'ok'],
      ['google', 'not_configured'],
    ]);
    expect(rows[0]!.certificate_expires_at?.getTime()).toBe(apple.expiresAt.getTime());
    apple.availability = { ok: false, reason: 'certificate_expired' };
    expect((await certCheck(t.wallet)).apple.status).toBe('certificate_expired');
    apple.expiresAt = null;
  });
});

describe('staff Wallet tab and resync (B-07, §19.5)', () => {
  it('lists passes and forces an update (wallet:resync, audited)', async () => {
    const b = await walletBiz();
    const c = await customerWithCard(b);
    await applePass(b, c);
    const detail = await call(t.app, 'get', `/api/v1/t/${b.slug}/customers/${c.id}`, b.u);
    expect(detail.body.wallet).toMatchObject({ apple: { upToDate: true }, google: null });
    const tab = await call(t.app, 'get', `/api/v1/t/${b.slug}/customers/${c.id}/wallet`, b.u);
    expect(tab.status).toBe(200);
    expect(tab.body.passes).toHaveLength(1);
    expect(tab.body.passes[0]).toMatchObject({ provider: 'apple', status: 'active', upToDate: true, devices: 0 });
    expect(tab.body.recentUpdates[0]).toMatchObject({ operation: 'create', outcome: 'success' });
    expect(JSON.stringify(tab.body)).not.toMatch(/serial|auth_token/i);

    const rs = await call(t.app, 'post', `/api/v1/t/${b.slug}/customers/${c.id}/wallet/resync`, b.u);
    expect([rs.status, rs.body]).toEqual([202, { queued: 1 }]);
    expect(await queued('wallet.apple.sync', { tenantId: b.tenantId })).toHaveLength(1);
    const audit = await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('audit_logs').select('action').where('tenant_id', '=', b.tenantId).where('action', '=', 'wallet.resync_requested').execute());
    expect(audit).toHaveLength(1);
    await drop('wallet.apple.sync', { tenantId: b.tenantId });
  });
});

describe('admin wallet health and dead letters (A-12)', () => {
  it('reports providers, delivery metrics and alerts; a dead letter can be retried once', async () => {
    const p = platformApp();
    try {
      const b = await walletBiz();
      const c = await customerWithCard(b);
      const pass = await applePass(b, c);
      await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.updateTable('wallet_passes').set({ content_version: sql`content_version + 1`, last_updated_at: sql`clock_timestamp()` }).where('id', '=', pass.id).execute());
      apple.script({ outcome: 'permanent_failure', httpStatus: 400, error: 'APNs: BadTopic' });
      expect(await runPassJob(t.wallet, { tenantId: b.tenantId, passId: pass.id }, { trigger: 'wallet.apple.sync' })).toBe('dead_letter');
      await setHealth(t.handle.db, 'google', 'degraded', { detail: 'Google 403' });

      const root = await platformAdmin(p);
      const h = await adminCall(p, root, 'get', '/wallet-health');
      expect(h.status).toBe(200);
      const appleRow = h.body.providers.find((x: { provider: string }) => x.provider === 'apple');
      expect(appleRow).toMatchObject({ enabled: true });
      expect(appleRow.activePasses).toBeGreaterThanOrEqual(1);
      expect(appleRow.deadLetters24h).toBeGreaterThanOrEqual(1);
      expect(h.body.alerts).toContainEqual({ code: 'degraded', provider: 'google' });

      const overview = await adminCall(p, root, 'get', '/overview');
      expect(overview.body.walletHealth).toMatchObject({ status: 'attention' });
      const detail = await adminCall(p, root, 'get', `/tenants/${b.tenantId}`);
      expect(detail.body.wallet.providers).toContainEqual(expect.objectContaining({ provider: 'apple', active: 1 }));

      const list = await adminCall(p, root, 'get', '/jobs/dead-letter');
      const item = list.body.items.find((i: { data: { passId?: string } }) => i.data?.passId === pass.id);
      expect(item).toMatchObject({ queue: 'wallet.apple.sync', deadLetter: true, error: 'APNs: BadTopic' });
      const retry = await adminCall(p, root, 'post', `/jobs/${item.id}/retry`).send({});
      expect(retry.status, JSON.stringify(retry.body)).toBe(202);
      expect(await queued('wallet.apple.sync', { passId: pass.id })).toHaveLength(1);
      const after = await adminCall(p, root, 'get', '/jobs/dead-letter');
      expect(after.body.items.find((i: { id: string }) => i.id === item.id)).toBeUndefined();
      await drop('wallet.apple.sync', { passId: pass.id });
      await drop('wallet.dead_letter', { passId: pass.id });
    } finally {
      await p.handle.close();
    }
  });
});
