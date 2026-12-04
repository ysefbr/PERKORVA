import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KeyRing } from '../../src/core/crypto/key-rings.js';
import type { TokenKeys } from '../../src/core/crypto/tokens.js';
import { withTenantTx } from '../../src/core/db/tenant-tx.js';
import { rotateTenantCredentials, tenantsWithStaleCredentials } from '../../src/modules/customers/index.js';
import { TEST_DB } from './env.js';
import { APP_ORIGIN, call, CARD_APP_URL, freshTotp, idemKey, KEY, loginStaff, post, registerVerified, STRONG_PASSWORD, tenantApp, TOKEN_KEYS, uniquePhone, type TestApp } from './helpers.js';
import { loyaltyBusiness, perVisit, type Biz } from './loyalty-helpers.js';

/** §12.4 key rotation: token pepper, QR derivation key and MFA encryption key (runbook key-rotation.md). */
const PEPPER_1 = TOKEN_KEYS.peppers.get(1)!;
const PEPPER_2 = Buffer.alloc(32, 21);
const QR_1 = TOKEN_KEYS.qrKeys.get(1)!;
const QR_2 = Buffer.alloc(32, 23);
const keys = (peppers: [number, Buffer][], pepperVersion: number, qrKeys: [number, Buffer][], qrVersion: number): TokenKeys => ({
  peppers: new Map(peppers),
  pepperVersion,
  qrKeys: new Map(qrKeys),
  qrVersion,
});

const apps: TestApp[] = [];
const app = (opts: Parameters<typeof tenantApp>[0] = {}) => {
  const a = tenantApp(opts);
  apps.push(a);
  return a;
};
let base: TestApp;
let owner: pg.Client;
beforeAll(async () => {
  base = app();
  owner = new pg.Client({ connectionString: TEST_DB.owner });
  await owner.connect();
});
afterAll(async () => {
  await owner.end();
  for (const a of apps.reverse()) await a.handle.close();
});

const sys = (tenantId: string) => ({ tenantId, userId: null, actorType: 'system' as const });
const cardOf = (t: TestApp, token: string) => request(t.app).get('/api/v1/public/card').set('Origin', new URL(CARD_APP_URL).origin).set('Authorization', `Card ${token}`);
const resolve = (t: TestApp, b: Biz, payload: string) => call(t.app, 'post', `/api/v1/t/${b.slug}/qr/resolve`, b.u).send({ payload });

async function customerWithCard(b: Biz) {
  const res = await call(base.app, 'post', `/api/v1/t/${b.slug}/customers`, b.u).set('Idempotency-Key', idemKey()).send({ firstName: 'Rotate', phone: uniquePhone(), marketingConsent: { granted: false } });
  expect(res.status).toBe(201);
  const token = (res.body.cardLinkUrl as string).split('/c/')[1]!;
  const card = await cardOf(base, token);
  return { id: res.body.customer.id as string, token, qr: card.body.qrValue as string };
}

const versions = (b: Biz) =>
  withTenantTx(base.handle.db, sys(b.tenantId), (tx) =>
    tx.selectFrom('customer_credentials').select(['kind', 'status', 'hash_key_version', 'derivation_key_version', 'revoked_reason']).where('tenant_id', '=', b.tenantId).orderBy('created_at').execute(),
  );

describe('token pepper rotation', () => {
  it('re-hashes QR credentials, migrates card links lazily, then works without the old pepper', async () => {
    const b = await loyaltyBusiness(base, { rules: perVisit() });
    const c = await customerWithCard(b);
    const rotated = keys([[1, PEPPER_1], [2, PEPPER_2]], 2, [[1, QR_1]], 1);
    const t2 = app({ tokens: rotated });

    expect(await tenantsWithStaleCredentials({ db: t2.handle.db, tokens: rotated })).toContain(b.tenantId);
    // Before the job, the old hashes still resolve (candidate versions).
    expect((await resolve(t2, b, c.qr)).status).toBe(200);
    expect(await rotateTenantCredentials({ db: t2.handle.db, tokens: rotated }, b.tenantId)).toEqual({ reissued: 0, rehashed: 1 });
    expect(await tenantsWithStaleCredentials({ db: t2.handle.db, tokens: rotated })).not.toContain(b.tenantId);
    // The card link migrates on use.
    expect((await cardOf(t2, c.token)).status).toBe(200);
    expect((await versions(b)).filter((v) => v.status === 'active').map((v) => [v.kind, v.hash_key_version]).sort()).toEqual([
      ['card_link', 2],
      ['qr', 2],
    ]);

    // Pepper V1 retired: the same card link and the same QR value still work.
    const t3 = app({ tokens: keys([[2, PEPPER_2]], 2, [[1, QR_1]], 1) });
    expect((await cardOf(t3, c.token)).body.qrValue).toBe(c.qr);
    expect((await resolve(t3, b, c.qr)).body.customer.id).toBe(c.id);
  });
});

describe('QR derivation key rotation', () => {
  it('re-issues QR credentials in batches, revokes the old QR and audits the run', async () => {
    const b = await loyaltyBusiness(base, { rules: perVisit() });
    const c1 = await customerWithCard(b);
    const c2 = await customerWithCard(b);
    const rotated = keys([[1, PEPPER_1]], 1, [[1, QR_1], [2, QR_2]], 2);
    const t4 = app({ tokens: rotated });

    expect(await rotateTenantCredentials({ db: t4.handle.db, tokens: rotated }, b.tenantId, 1)).toEqual({ reissued: 2, rehashed: 0 });
    expect((await resolve(t4, b, c1.qr)).body.code).toBe('QR_NOT_FOUND');
    const fresh = (await cardOf(t4, c1.token)).body.qrValue as string;
    expect(fresh).not.toBe(c1.qr);
    expect((await resolve(t4, b, fresh)).body.customer.id).toBe(c1.id);
    expect((await resolve(t4, b, (await cardOf(t4, c2.token)).body.qrValue)).body.customer.id).toBe(c2.id);

    const v = await versions(b);
    expect(v.filter((x) => x.kind === 'qr' && x.status === 'revoked').map((x) => x.revoked_reason)).toEqual(['key_rotation', 'key_rotation']);
    expect(v.filter((x) => x.kind === 'qr' && x.status === 'active').map((x) => x.derivation_key_version)).toEqual([2, 2]);
    const audits = await withTenantTx(base.handle.db, sys(b.tenantId), (tx) => tx.selectFrom('audit_logs').select('metadata').where('action', '=', 'security.qr_credentials_rotated').execute());
    expect(audits.map((a) => a.metadata)).toEqual([expect.objectContaining({ customers: 1, qrKeyVersion: 2 }), expect.objectContaining({ customers: 1, qrKeyVersion: 2 })]);
    // A second run finds nothing to do.
    expect(await rotateTenantCredentials({ db: t4.handle.db, tokens: rotated }, b.tenantId)).toEqual({ reissued: 0, rehashed: 0 });
  });
});

describe('MFA encryption key rotation', () => {
  it('re-encrypts a TOTP secret with the current key at the next sign-in', async () => {
    const email = await registerVerified(base);
    const s = await loginStaff(base, email);
    const setup = await post(base.app, '/api/v1/auth/mfa/setup', APP_ORIGIN, { cookie: s.cookie!, csrf: s.csrf! });
    const secret = setup.body.secret as string;
    const userId = (await owner.query(`select id from users where email = $1`, [email])).rows[0].id as string;
    await post(base.app, '/api/v1/auth/mfa/enable', APP_ORIGIN, { cookie: s.cookie!, csrf: s.csrf! }).send({ secret, code: await freshTotp(userId, secret) }).expect(200);

    const K2 = Buffer.alloc(32, 29);
    const both: KeyRing = { keys: new Map([[1, KEY], [2, K2]]), current: 2 };
    const tA = app({ mfaRing: both });
    expect((await loginStaff(tA, email, STRONG_PASSWORD, await freshTotp(userId, secret))).res.status).toBe(200);
    expect((await owner.query(`select mfa_key_version from users where id = $1`, [userId])).rows[0].mfa_key_version).toBe(2);

    const onlyNew = app({ mfaRing: { keys: new Map([[2, K2]]), current: 2 } });
    expect((await loginStaff(onlyNew, email, STRONG_PASSWORD, await freshTotp(userId, secret))).res.status).toBe(200);
  });
});
