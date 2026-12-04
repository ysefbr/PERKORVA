import { createHash } from 'node:crypto';
import http2 from 'node:http2';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { sql } from 'kysely';
import request from 'supertest';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deriveQrToken } from '../../src/core/crypto/tokens.js';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { AppleWalletProvider, type AppleConfig } from '../../src/modules/wallet/providers/apple/apple-provider.js';
import { customerChanged, rotateAppleAuth, runPassJob, tenantsWithStaleAppleAuth, WalletRetryError } from '../../src/modules/wallet/wallet-update.service.js';
import { makePki, unzip, verifyPkcs7, type TestPki } from '../wallet-fixtures.js';
import { TEST_DB } from './env.js';
import { APPLE_AUTH_KEY, call, CARD_APP_URL, idemKey, tenantApp, TEST_PASS_TYPE_ID, TOKEN_KEYS, uniquePhone, type TestApp } from './helpers.js';
import { loyaltyBusiness, perVisit, visit, type Biz } from './loyalty-helpers.js';

/** §26.8 Apple: `.pkpass` build and signature, APNs over HTTP/2, the PassKit web service, certificate health. */
let pki: TestPki;
let t: TestApp;
let apns: http2.Http2SecureServer;
let apnsOrigin: string;
interface Push {
  path: string;
  topic: string | undefined;
  body: string;
  clientCN: string | undefined;
}
const pushes: Push[] = [];
const apnsReplies: { status: number; body?: unknown; headers?: Record<string, string> }[] = [];
const CARD_ORIGIN = new URL(CARD_APP_URL).origin;
const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });
const BASE = '/api/v1/wallet/apple/v1';
const DEVICE = 'a1b2c3d4e5f6device';
const PUSH_TOKEN = 'ab'.repeat(32);

function appleConfig(p: TestPki): AppleConfig {
  return {
    passTypeId: TEST_PASS_TYPE_ID,
    teamId: 'TEAM123456',
    signerCert: p.signerCertPem,
    signerKey: p.signerKeyPem,
    wwdr: p.caPem,
    authKeys: new Map([[1, APPLE_AUTH_KEY]]),
    authKeyVersion: 1,
    webServiceUrl: 'https://api.test.invalid/api/v1/wallet/apple',
    apnsOrigin,
    apnsCa: p.caPem,
    productName: 'Loyalty Test',
  };
}

async function setFlag(on: boolean) {
  const c = new pg.Client({ connectionString: TEST_DB.platform });
  await c.connect();
  await c.query(`update platform_settings set value = $1::jsonb where key = 'wallet.apple.enabled'`, [JSON.stringify(on)]);
  await c.end();
}

beforeAll(async () => {
  pki = makePki();
  apns = http2.createSecureServer({ key: pki.serverKeyPem, cert: pki.serverCertPem, ca: pki.caPem, requestCert: true, rejectUnauthorized: true });
  apns.on('stream', (stream, headers) => {
    const chunks: Buffer[] = [];
    stream.on('data', (d: Buffer) => chunks.push(d));
    stream.on('end', () => {
      const socket = stream.session?.socket as unknown as { getPeerCertificate(): { subject?: { CN?: string } } };
      pushes.push({ path: String(headers[':path']), topic: headers['apns-topic'] as string | undefined, body: Buffer.concat(chunks).toString(), clientCN: socket.getPeerCertificate().subject?.CN });
      const reply = apnsReplies.shift() ?? { status: 200 };
      stream.respond({ ':status': reply.status, ...(reply.headers ?? {}) });
      stream.end(reply.body ? JSON.stringify(reply.body) : undefined);
    });
  });
  await new Promise<void>((r) => apns.listen(0, '127.0.0.1', () => r()));
  apnsOrigin = `https://localhost:${(apns.address() as AddressInfo).port}`;
  t = tenantApp({ walletProviders: { apple: new AppleWalletProvider(appleConfig(pki)) } });
  await setFlag(true);
});
afterAll(async () => {
  await setFlag(false);
  (t.wallet.providers.apple as AppleWalletProvider).apns.close();
  await t.handle.close();
  await new Promise((r) => apns.close(r));
});

async function customerWithCard(b: Biz) {
  const res = await call(t.app, 'post', `/api/v1/t/${b.slug}/customers`, b.u).set('Idempotency-Key', idemKey()).send({ firstName: 'Sami', phone: uniquePhone(), marketingConsent: { granted: false } });
  return { id: res.body.customer.id as string, token: (res.body.cardLinkUrl as string).split('/c/')[1]! };
}
const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};
async function download(token: string): Promise<{ status: number; body: Buffer; code?: string }> {
  const ticket = await request(t.app).post('/api/v1/public/card/wallet/apple/ticket').set('Origin', CARD_ORIGIN).set('Authorization', `Card ${token}`).send({});
  if (ticket.status !== 200) return { status: ticket.status, body: Buffer.alloc(0), code: ticket.body.code };
  const res = await request(t.app).get(new URL(ticket.body.downloadUrl).pathname).buffer(true).parse(binary);
  return { status: res.status, body: res.body as Buffer };
}

/** pass.json schema (the subset Apple requires for a store card, §18.9). */
const Field = z.object({ key: z.string().min(1), value: z.union([z.string(), z.number()]), label: z.string().optional(), changeMessage: z.string().includes('%@').optional() });
const PassJson = z.object({
  formatVersion: z.literal(1),
  passTypeIdentifier: z.literal(TEST_PASS_TYPE_ID),
  teamIdentifier: z.string().length(10),
  serialNumber: z.uuid(),
  organizationName: z.string().min(1),
  description: z.string().min(1),
  authenticationToken: z.string().min(16),
  webServiceURL: z.string().startsWith('https://'),
  backgroundColor: z.string().regex(/^rgb\(\d+, \d+, \d+\)$/),
  storeCard: z.object({ headerFields: z.array(Field).length(1), primaryFields: z.array(Field).length(1), secondaryFields: z.array(Field), auxiliaryFields: z.array(Field), backFields: z.array(Field) }),
  barcodes: z.array(z.object({ format: z.literal('PKBarcodeFormatQR'), message: z.string(), messageEncoding: z.literal('iso-8859-1'), altText: z.string() })).length(1),
});

describe('.pkpass build (§26.8)', () => {
  it('ZIP has pass.json, manifest, signature and icon; SHA-1 manifest matches; PKCS#7 verifies; barcode = derived QR', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 8 }) });
    const c = await customerWithCard(b);
    const res = await download(c.token);
    expect(res.status).toBe(200);
    const files = unzip(res.body);
    for (const f of ['pass.json', 'manifest.json', 'signature', 'icon.png', 'icon@2x.png', 'logo.png', 'fr.lproj/pass.strings', 'ar.lproj/pass.strings', 'en.lproj/pass.strings']) expect(files.has(f), f).toBe(true);
    const manifest = JSON.parse(files.get('manifest.json')!.toString()) as Record<string, string>;
    for (const [name, sha1] of Object.entries(manifest)) expect(createHash('sha1').update(files.get(name)!).digest('hex'), name).toBe(sha1);
    expect(Object.keys(manifest).sort()).toEqual([...files.keys()].filter((f) => f !== 'manifest.json' && f !== 'signature').sort());
    const sig = verifyPkcs7(files.get('signature')!, files.get('manifest.json')!, pki.caPem);
    expect(sig).toEqual({ ok: true, signerCN: 'Pass Type ID: pass.test.loyalty' });
    // A tampered manifest no longer verifies.
    expect(verifyPkcs7(files.get('signature')!, Buffer.from(files.get('manifest.json')!.toString().replace('"', ' "')), pki.caPem).ok).toBe(false);

    const pass = PassJson.parse(JSON.parse(files.get('pass.json')!.toString()));
    const qr = await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('customer_credentials').select('id').where('customer_id', '=', c.id).where('kind', '=', 'qr').where('status', '=', 'active').executeTakeFirstOrThrow());
    expect(pass.barcodes[0]!.message).toBe(deriveQrToken(TOKEN_KEYS, qr.id));
    expect(pass.storeCard.headerFields[0]).toMatchObject({ key: 'progress', label: 'progress', value: '0 / 8 washes', changeMessage: '%@' });
    expect(pass.storeCard.primaryFields[0]!.value).toBe('Free wash'); // shared reward formatter
    expect(pass.organizationName).toBe((await call(t.app, 'get', `/api/v1/t/${b.slug}`, b.u)).body.tenant.name);
    expect(files.get('fr.lproj/pass.strings')!.toString()).toContain('"progress" = "Progression";');
    const row = await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('wallet_passes').selectAll().where('customer_id', '=', c.id).executeTakeFirstOrThrow());
    expect(pass.serialNumber).toBe(row.serial_number);
    expect(pass.authenticationToken).toHaveLength(43);
  });
});

describe('PassKit web service and APNs (§18.9, §26.8)', () => {
  it('registers devices, lists changed serials, pushes with the pass topic, serves 200/304, handles 410 and 429, and unregisters', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 8 }) });
    const c = await customerWithCard(b);
    const files = unzip((await download(c.token)).body);
    const pj = JSON.parse(files.get('pass.json')!.toString()) as { serialNumber: string; authenticationToken: string };
    const serial = pj.serialNumber;
    const auth = `ApplePass ${pj.authenticationToken}`;
    const reg = (device = DEVICE) => request(t.app).post(`${BASE}/devices/${device}/registrations/${TEST_PASS_TYPE_ID}/${serial}`);

    expect((await reg().set('Authorization', 'ApplePass wrong-token-0123456789').send({ pushToken: PUSH_TOKEN })).status).toBe(401);
    expect((await request(t.app).post(`${BASE}/devices/${DEVICE}/registrations/pass.other.type/${serial}`).set('Authorization', auth).send({ pushToken: PUSH_TOKEN })).status).toBe(404);
    expect((await reg().set('Authorization', auth).send({ pushToken: PUSH_TOKEN })).status).toBe(201);
    expect((await reg().set('Authorization', auth).send({ pushToken: PUSH_TOKEN })).status).toBe(200);

    const list1 = await request(t.app).get(`${BASE}/devices/${DEVICE}/registrations/${TEST_PASS_TYPE_ID}`);
    expect(list1.status).toBe(200);
    expect(list1.body.serialNumbers).toEqual([serial]);
    expect(list1.body.lastUpdated).toMatch(/^\d{16,}$/);
    expect((await request(t.app).get(`${BASE}/devices/${DEVICE}/registrations/${TEST_PASS_TYPE_ID}?passesUpdatedSince=${list1.body.lastUpdated}`)).status).toBe(204);

    const get1 = await request(t.app).get(`${BASE}/passes/${TEST_PASS_TYPE_ID}/${serial}`).set('Authorization', auth).buffer(true).parse(binary);
    expect(get1.status).toBe(200);
    expect(get1.headers['content-type']).toContain('application/vnd.apple.pkpass');
    const lastModified = get1.headers['last-modified']!;
    expect((await request(t.app).get(`${BASE}/passes/${TEST_PASS_TYPE_ID}/${serial}`).set('Authorization', auth).set('If-Modified-Since', lastModified)).status).toBe(304);
    expect((await request(t.app).get(`${BASE}/passes/${TEST_PASS_TYPE_ID}/${serial}`)).status).toBe(401);

    // A visit changes the content → push with the pass topic and an empty JSON body.
    await new Promise((r) => setTimeout(r, 1100)); // Last-Modified has 1-second precision
    await visit(t, b, c.id);
    expect(await customerChanged(t.wallet, { tenantId: b.tenantId, customerId: c.id })).toEqual({ changed: 1 });
    const passId = (await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('wallet_passes').select('id').where('serial_number', '=', serial).executeTakeFirstOrThrow())).id;
    expect(await runPassJob(t.wallet, { tenantId: b.tenantId, passId }, { trigger: 'wallet.apple.sync' })).toBe('success');
    expect(pushes.at(-1)).toEqual({ path: `/3/device/${PUSH_TOKEN}`, topic: TEST_PASS_TYPE_ID, body: '{}', clientCN: 'Pass Type ID: pass.test.loyalty' });

    const list2 = await request(t.app).get(`${BASE}/devices/${DEVICE}/registrations/${TEST_PASS_TYPE_ID}?passesUpdatedSince=${list1.body.lastUpdated}`);
    expect(list2.body.serialNumbers).toEqual([serial]);
    const get2 = await request(t.app).get(`${BASE}/passes/${TEST_PASS_TYPE_ID}/${serial}`).set('Authorization', auth).set('If-Modified-Since', lastModified).buffer(true).parse(binary);
    expect(get2.status).toBe(200);
    const pj2 = JSON.parse(unzip(get2.body as Buffer).get('pass.json')!.toString()) as { storeCard: { headerFields: { value: string }[] } };
    expect(pj2.storeCard.headerFields[0]!.value).toBe('1 / 8 washes');

    // 429 → retry (job retried by pg-boss); 410 → registration and orphaned device deleted.
    const bump = () => withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.updateTable('wallet_passes').set({ content_version: sql`content_version + 1`, last_updated_at: sql`clock_timestamp()` }).where('id', '=', passId).execute());
    await bump();
    apnsReplies.push({ status: 429, body: { reason: 'TooManyRequests' }, headers: { 'retry-after': '30' } });
    await expect(runPassJob(t.wallet, { tenantId: b.tenantId, passId }, { trigger: 'wallet.apple.sync' })).rejects.toBeInstanceOf(WalletRetryError);
    expect(await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('wallet_registrations').select('device_id').where('pass_id', '=', passId).execute())).toHaveLength(1);
    apnsReplies.push({ status: 410, body: { reason: 'Unregistered' } });
    expect(await runPassJob(t.wallet, { tenantId: b.tenantId, passId }, { trigger: 'wallet.apple.sync' })).toBe('success');
    expect(await withTenantTx(t.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('wallet_registrations').select('device_id').where('pass_id', '=', passId).execute())).toHaveLength(0);
    expect(await t.handle.db.selectFrom('wallet_devices').select('id').where('device_library_id', '=', DEVICE).execute()).toHaveLength(0);

    // Re-register, then DELETE: registration and device gone.
    expect((await reg().set('Authorization', auth).send({ pushToken: PUSH_TOKEN })).status).toBe(201);
    expect((await request(t.app).delete(`${BASE}/devices/${DEVICE}/registrations/${TEST_PASS_TYPE_ID}/${serial}`).set('Authorization', auth)).status).toBe(200);
    expect(await t.handle.db.selectFrom('wallet_devices').select('id').where('device_library_id', '=', DEVICE).execute()).toHaveLength(0);
    expect((await request(t.app).post(`${BASE}/log`).send({ logs: ['test message'] })).status).toBe(200);
  });

  it('a revoked pass is still served, voided and without a barcode', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 8 }) });
    const c = await customerWithCard(b);
    const pj = JSON.parse(unzip((await download(c.token)).body).get('pass.json')!.toString()) as { serialNumber: string; authenticationToken: string };
    expect((await call(t.app, 'post', `/api/v1/t/${b.slug}/customers/${c.id}/deactivate`, b.u).send({ reason: 'closed account' })).status).toBe(200);
    const res = await request(t.app).get(`${BASE}/passes/${TEST_PASS_TYPE_ID}/${pj.serialNumber}`).set('Authorization', `ApplePass ${pj.authenticationToken}`).buffer(true).parse(binary);
    expect(res.status).toBe(200);
    const voided = JSON.parse(unzip(res.body as Buffer).get('pass.json')!.toString()) as Record<string, unknown>;
    expect(voided.voided).toBe(true);
    expect(voided.barcodes).toBeUndefined();
  });
});

describe('certificate health (§18.8, §26.8)', () => {
  it('an expired test certificate hides the button and refuses downloads with 503', async () => {
    const expired = makePki({ signerNotAfter: new Date(Date.now() - 86_400_000) });
    const e = tenantApp({ walletProviders: { apple: new AppleWalletProvider({ ...appleConfig(expired) }) } });
    try {
      const b = await loyaltyBusiness(e, { rules: perVisit({ requiredPoints: 8 }) });
      const res = await call(e.app, 'post', `/api/v1/t/${b.slug}/customers`, b.u).set('Idempotency-Key', idemKey()).send({ firstName: 'Sami', phone: uniquePhone(), marketingConsent: { granted: false } });
      const token = (res.body.cardLinkUrl as string).split('/c/')[1]!;
      const cardRes = await request(e.app).get('/api/v1/public/card').set('Origin', CARD_ORIGIN).set('Authorization', `Card ${token}`);
      expect(cardRes.body.wallet.apple).toBe(false);
      const ticket = await request(e.app).post('/api/v1/public/card/wallet/apple/ticket').set('Origin', CARD_ORIGIN).set('Authorization', `Card ${token}`).send({});
      expect(ticket.status).toBe(503);
      expect(ticket.body).toMatchObject({ code: 'WALLET_UNAVAILABLE', provider: 'apple', reason: 'certificate_expired' });
      expect((e.wallet.providers.apple as AppleWalletProvider).certificateExpiresAt()!.getTime()).toBeLessThan(Date.now());
    } finally {
      await e.handle.close();
    }
  });
});

describe('Apple auth-key rotation (§12.4, ADR 0018)', () => {
  it('hands the new token over through an update; the first use promotes it; the old token then stops', async () => {
    const b = await loyaltyBusiness(t, { rules: perVisit({ requiredPoints: 8 }) });
    const c = await customerWithCard(b);
    const pj1 = JSON.parse(unzip((await download(c.token)).body).get('pass.json')!.toString()) as { serialNumber: string; authenticationToken: string };
    const pass = (serial: string, token: string, app = t.app) => request(app).get(`${BASE}/passes/${TEST_PASS_TYPE_ID}/${serial}`).set('Authorization', `ApplePass ${token}`).buffer(true).parse(binary);

    // Deploy V2 next to V1 (worker and API): the provider signs new tokens with V2.
    const keys = new Map([[1, APPLE_AUTH_KEY], [2, Buffer.alloc(32, 31)]]);
    const t2 = tenantApp({ walletProviders: { apple: new AppleWalletProvider({ ...appleConfig(pki), authKeys: keys, authKeyVersion: 2 }) }, appleAuth: { keys, version: 2 } });
    try {
      expect(await tenantsWithStaleAppleAuth(t2.wallet)).toContain(b.tenantId);
      expect(await rotateAppleAuth(t2.wallet, b.tenantId)).toEqual({ handedOver: 1 });
      expect(await tenantsWithStaleAppleAuth(t2.wallet)).not.toContain(b.tenantId);
      const row = () => withTenantTx(t2.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('wallet_passes').select(['auth_key_version', 'pending_auth_key_version', 'content_version']).where('customer_id', '=', c.id).executeTakeFirstOrThrow());
      expect(await row()).toMatchObject({ auth_key_version: 1, pending_auth_key_version: 2 });

      // The device fetches the update with its OLD token and receives the NEW one.
      const update = await pass(pj1.serialNumber, pj1.authenticationToken, t2.app);
      expect(update.status).toBe(200);
      const pj2 = JSON.parse(unzip(update.body as Buffer).get('pass.json')!.toString()) as { authenticationToken: string };
      expect(pj2.authenticationToken).not.toBe(pj1.authenticationToken);
      expect(await row()).toMatchObject({ auth_key_version: 1, pending_auth_key_version: 2 }); // old token still current

      // Its first call with the new token promotes it; the old token no longer works.
      expect((await pass(pj1.serialNumber, pj2.authenticationToken, t2.app)).status).toBe(200);
      expect(await row()).toMatchObject({ auth_key_version: 2, pending_auth_key_version: null });
      expect((await pass(pj1.serialNumber, pj1.authenticationToken, t2.app)).status).toBe(401);
      // Nothing left to hand over, and no key is needed to verify (hashes only).
      expect(await rotateAppleAuth(t2.wallet, b.tenantId)).toEqual({ handedOver: 0 });
    } finally {
      (t2.wallet.providers.apple as AppleWalletProvider).apns.close();
      await t2.handle.close();
    }
  });
});
