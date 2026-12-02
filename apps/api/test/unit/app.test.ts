import { Writable } from 'node:stream';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { REDACT_PATHS } from '../../src/core/logging/logger.js';

function captureLogger() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  return { logger: pino({ level: 'info', redact: { paths: [...REDACT_PATHS], censor: '[redacted]' } }, stream), lines };
}

describe('HTTP foundation (plan §3.3, §19.1)', () => {
  it('serves /healthz with the surface and a request id', async () => {
    const { logger } = captureLogger();
    const app = buildApp({ surface: 'tenant', logger, ping: async () => {} });
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', surface: 'tenant' });
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('reports readiness from the database ping', async () => {
    const { logger } = captureLogger();
    const up = buildApp({ surface: 'platform', logger, ping: async () => {} });
    expect((await request(up).get('/readyz')).status).toBe(200);
    const down = buildApp({
      surface: 'platform',
      logger,
      ping: async () => {
        throw new Error('db down');
      },
    });
    const res = await request(down).get('/readyz');
    expect(res.status).toBe(503);
    expect(res.body.db).toBe('unavailable');
  });

  it('returns problem+json for unknown routes, with the request id', async () => {
    const { logger } = captureLogger();
    const app = buildApp({ surface: 'tenant', logger, ping: async () => {} });
    const res = await request(app).get('/api/v1/nope').set('x-request-id', 'test-req-12345');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({ code: 'ROUTE_NOT_FOUND', status: 404, requestId: 'test-req-12345' });
  });

  it('rejects malformed JSON as VALIDATION_FAILED and oversized bodies as PAYLOAD_TOO_LARGE', async () => {
    const { logger } = captureLogger();
    const app = buildApp({ surface: 'tenant', logger, ping: async () => {} });
    const bad = await request(app).post('/healthz').set('content-type', 'application/json').send('{"a":');
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
    const big = await request(app)
      .post('/healthz')
      .set('content-type', 'application/json')
      .send(JSON.stringify({ x: 'a'.repeat(110_000) }));
    expect(big.status).toBe(413);
    expect(big.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('sets security headers and hides the framework', async () => {
    const { logger } = captureLogger();
    const app = buildApp({ surface: 'tenant', logger, ping: async () => {} });
    const res = await request(app).get('/healthz');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['strict-transport-security']).toContain('max-age=31536000');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('logs path only, never query strings, and redacts secrets', async () => {
    const { logger, lines } = captureLogger();
    const app = buildApp({ surface: 'tenant', logger, ping: async () => {} });
    await request(app).get('/healthz?token=secret-value').set('authorization', 'Card ct1_secret');
    const all = lines.join('\n');
    expect(all).toContain('"path":"/healthz"');
    expect(all).not.toContain('secret-value');
    expect(all).not.toContain('ct1_secret');
    logger.info({ req: { headers: { authorization: 'Bearer x', cookie: 'a=b' } }, user: { phone: '+21612345678' } }, 'probe');
    const probe = lines.at(-1) ?? '';
    expect(probe).not.toContain('Bearer x');
    expect(probe).not.toContain('a=b');
    expect(probe).not.toContain('+21612345678');
  });
});
