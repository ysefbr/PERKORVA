import { createVerify, generateKeyPairSync } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PassContent } from '../../src/modules/wallet/pass-content.js';
import { classIdFor, GoogleWalletProvider, objectIdFor, saveJwt, type GoogleConfig } from '../../src/modules/wallet/providers/google/google-provider.js';
import type { WalletPassRow } from '../../src/modules/wallet/providers/wallet-provider.js';

/** §26.8 Google adapter against a fake Wallet API: insert → 409 → patch; 404 on patch → re-insert; JWT. */
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
interface Req {
  method: string;
  path: string;
  auth: string | undefined;
  body: Record<string, unknown>;
}
const requests: Req[] = [];
const replies: number[] = [];
let server: Server;
let cfg: GoogleConfig;

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      requests.push({ method: req.method!, path: req.url!, auth: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks).toString() || '{}') });
      const status = replies.shift() ?? 200;
      res.writeHead(status, { 'content-type': 'application/json', ...(status === 429 ? { 'retry-after': '12' } : {}) });
      res.end(JSON.stringify(status < 300 ? {} : { error: { code: status } }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  cfg = {
    issuerId: '3388000000012345678',
    serviceAccount: { client_email: 'wallet@project.iam.gserviceaccount.com', private_key: privateKey },
    apiOrigin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    cardOrigin: 'https://card.test.invalid',
    programLogoUrl: 'https://assets.test.invalid/logo.png',
    issuerName: 'Loyalty Test',
    tokenSource: { token: async () => 'test-access-token' },
  };
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));
beforeEach(() => {
  requests.length = 0;
  replies.length = 0;
});

const content: PassContent = {
  schemaVersion: 2,
  tenant: { id: '01900000-0000-7000-8000-000000000001', name: 'Atlas Car Care', categoryIconKey: 'car', logoUrl: null, colors: { bg: '#0f766e', fg: '#ffffff', label: '#ccfbf1' }, address: 'Rue de Marseille, 1000 Tunis', phone: null, locations: [{ lat: 36.8, lng: 10.18 }] },
  customer: { firstName: 'Sami', memberCode: 'K7Q2M9XA', memberSince: '2026-11-01' },
  program: { status: 'active', earningModel: 'per_visit' },
  progress: { earned: 7, required: 10, unitSingular: 'wash', unitPlural: 'washes', display: 'dots' },
  reward: { nextRewardText: 'Free service: Exterior wash', availableCount: 1, nextExpiry: '2026-12-31T10:00:00.000Z' },
  qrValue: 'LC1.abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG',
  state: 'active',
  locale: 'en',
};
const pass = { serial_number: '0b8f2a4e-3c1d-4e5f-9a7b-112233445566' } as WalletPassRow;

describe('Google Wallet adapter', () => {
  it('class insert → 409 → patch; object insert → 409 → patch; save link with a verifiable JWT', async () => {
    const g = new GoogleWalletProvider(cfg);
    replies.push(409, 200);
    const cls = await g.ensureTenantResources({ tenantId: content.tenant.id }, content);
    expect(cls).toMatchObject({ outcome: 'success', externalId: classIdFor(cfg.issuerId, content.tenant.id) });
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual(['POST /walletobjects/v1/loyaltyClass', `PATCH /walletobjects/v1/loyaltyClass/${encodeURIComponent(classIdFor(cfg.issuerId, content.tenant.id))}`]);
    expect(requests[0]!.auth).toBe('Bearer test-access-token');
    expect(requests[0]!.body).toMatchObject({ programName: 'Atlas Car Care', issuerName: 'Loyalty Test', hexBackgroundColor: '#0f766e', reviewStatus: 'UNDER_REVIEW', programLogo: { sourceUri: { uri: cfg.programLogoUrl } } });

    requests.length = 0;
    replies.push(409, 200);
    const created = await g.createPass({ tenantId: content.tenant.id }, pass, content);
    expect(requests.map((r) => r.method)).toEqual(['POST', 'PATCH']);
    const object = requests[0]!.body;
    expect(object).toMatchObject({
      id: objectIdFor(cfg.issuerId, pass.serial_number),
      classId: classIdFor(cfg.issuerId, content.tenant.id),
      state: 'ACTIVE',
      accountName: 'Sami',
      accountId: 'K7Q2M9XA',
      loyaltyPoints: { label: 'Washes', balance: { string: '7 / 10' } }, // progress, never a spendable balance
      secondaryLoyaltyPoints: { balance: { int: 1 } },
      barcode: { type: 'QR_CODE', value: content.qrValue, alternateText: 'K7Q2M9XA' },
    });
    expect(created.kind).toBe('save_url');
    const jwt = (created as { url: string }).url.replace('https://pay.google.com/gp/v/save/', '');
    const [h, p, s] = jwt.split('.');
    expect(createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(s!, 'base64url'))).toBe(true);
    expect(JSON.parse(Buffer.from(h!, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(JSON.parse(Buffer.from(p!, 'base64url').toString())).toMatchObject({
      iss: cfg.serviceAccount.client_email,
      aud: 'google',
      typ: 'savetowallet',
      origins: ['https://card.test.invalid'],
      payload: { loyaltyObjects: [{ id: objectIdFor(cfg.issuerId, pass.serial_number) }] },
    });
  });

  it('PATCH with absolute values; 404 → re-insert; 429 → retry with Retry-After; 401 → credentials; 400 → permanent', async () => {
    const g = new GoogleWalletProvider(cfg);
    replies.push(404, 200);
    expect(await g.syncPass({ tenantId: content.tenant.id }, pass, content)).toMatchObject({ outcome: 'success' });
    expect(requests.map((r) => r.method)).toEqual(['PATCH', 'POST']);
    expect(requests[0]!.body).toEqual(requests[1]!.body);

    replies.push(429);
    expect(await g.syncPass({ tenantId: content.tenant.id }, pass, content)).toMatchObject({ outcome: 'retry', httpStatus: 429, retryAfterSec: 12 });
    replies.push(401);
    expect(await g.syncPass({ tenantId: content.tenant.id }, pass, content)).toMatchObject({ outcome: 'retry', httpStatus: 401, credentials: true });
    replies.push(400);
    expect(await g.syncPass({ tenantId: content.tenant.id }, pass, content)).toMatchObject({ outcome: 'permanent_failure', httpStatus: 400 });
  });

  it('invalidation sets INACTIVE without a barcode; an object Google never stored needs nothing', async () => {
    const g = new GoogleWalletProvider(cfg);
    expect(await g.invalidate({ tenantId: content.tenant.id }, pass, content)).toMatchObject({ outcome: 'success' });
    expect(requests[0]).toMatchObject({ method: 'PATCH', body: { state: 'INACTIVE', barcode: null } });
    replies.push(404);
    expect(await g.invalidate({ tenantId: content.tenant.id }, pass, content)).toMatchObject({ outcome: 'success', httpStatus: 404 });
  });

  it('the save JWT is bound to the card origin only', () => {
    const jwt = saveJwt(cfg, 'x.pass_1', new Date('2026-12-01T00:00:00Z'));
    expect(JSON.parse(Buffer.from(jwt.split('.')[1]!, 'base64url').toString())).toMatchObject({ iat: 1_796_083_200, origins: ['https://card.test.invalid'] });
  });
});
