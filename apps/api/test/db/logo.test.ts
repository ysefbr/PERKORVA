import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, tenantApp, trialBusiness, type TestApp } from './helpers.js';

/** Uploaded business logos must be served back through the public logo URL (RLS applies there too). */
let t: TestApp;
beforeAll(() => {
  t = tenantApp();
});
afterAll(async () => {
  await t.handle.close();
});

// 1×1 transparent PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

describe('public logo', () => {
  it('serves an uploaded logo at the URL the upload returns', async () => {
    const b = await trialBusiness(t, 'pro');
    const up = await call(t.app, 'put', `/api/v1/t/${b.slug}/logo`, b.u).send({ dataBase64: PNG.toString('base64') });
    expect(up.status).toBe(200);
    const res = await request(t.app).get(up.body.logoUrl as string).buffer(true);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(res.body as Buffer, PNG)).toBe(0);
  });

  it('returns 404 for a tenant without a logo', async () => {
    const b = await trialBusiness(t, 'pro');
    const res = await request(t.app).get(`/api/v1/public/logo/${b.tenantId}`);
    expect(res.status).toBe(404);
  });
});
