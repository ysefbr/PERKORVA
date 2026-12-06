import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { LocalObjectStore, objectStoreFromEnv, S3ObjectStore } from '../../src/core/storage/object-store.js';

describe('S3ObjectStore (Cloudflare R2)', () => {
  const objects = new Map<string, { body: Buffer; contentType: string }>();
  let lastAuth = '';
  let lastSha = '';
  let port = 0;
  let server: ReturnType<typeof createServer>;

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        lastAuth = String(req.headers.authorization ?? '');
        lastSha = String(req.headers['x-amz-content-sha256'] ?? '');
        const key = (req.url ?? '').replace(/^\/my-bucket\//, '');
        if (req.method === 'PUT') {
          objects.set(key, { body, contentType: String(req.headers['content-type'] ?? '') });
          res.writeHead(200).end();
        } else if (req.method === 'GET') {
          const hit = objects.get(key);
          if (!hit) return res.writeHead(404).end();
          res.writeHead(200, { 'content-type': hit.contentType }).end(hit.body);
        } else if (req.method === 'DELETE') {
          objects.delete(key);
          res.writeHead(204).end();
        } else {
          res.writeHead(405).end();
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    port = (server.address() as { port: number }).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('signs requests with AWS4-HMAC-SHA256 and round-trips put/get/delete', async () => {
    const store = new S3ObjectStore({
      endpoint: `http://127.0.0.1:${port}`,
      bucket: 'my-bucket',
      accessKeyId: 'AKIA_TEST',
      secretAccessKey: 'SECRET_TEST',
      region: 'auto',
    });

    await store.put('invoices/t1/inv-1.pdf', Buffer.from('%PDF-1.4'), 'application/pdf');
    expect(lastAuth).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIA_TEST\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=.*, Signature=[a-f0-9]{64}$/);
    expect(lastSha).toMatch(/^[a-f0-9]{64}$/);

    const got = await store.get('invoices/t1/inv-1.pdf');
    expect(got?.toString('utf8')).toBe('%PDF-1.4');

    await store.delete('invoices/t1/inv-1.pdf');
    expect(await store.get('invoices/t1/inv-1.pdf')).toBeNull();
  });

  it('rejects invalid or path-traversal keys', async () => {
    const store = new S3ObjectStore({ endpoint: `http://127.0.0.1:${port}`, bucket: 'b', accessKeyId: 'a', secretAccessKey: 's' });
    await expect(store.get('../secret')).rejects.toThrow(/invalid object key/);
    await expect(store.put('Upper/Bad', Buffer.from('x'), 'text/plain')).rejects.toThrow(/invalid object key/);
  });

  it('selects LocalObjectStore or S3ObjectStore from env and validates R2 vars', () => {
    expect(objectStoreFromEnv({ OBJECT_STORE_PROVIDER: 'local', OBJECT_STORE_DIR: '.data/objects', R2_REGION: 'auto' })).toBeInstanceOf(LocalObjectStore);
    expect(
      objectStoreFromEnv({
        OBJECT_STORE_PROVIDER: 'r2',
        OBJECT_STORE_DIR: '.data/objects',
        R2_ENDPOINT: 'https://acc.r2.cloudflarestorage.com',
        R2_BUCKET: 'perkorva-prod',
        R2_ACCESS_KEY_ID: 'id',
        R2_SECRET_ACCESS_KEY: 'sec',
        R2_REGION: 'auto',
      }),
    ).toBeInstanceOf(S3ObjectStore);

    const KEY = Buffer.alloc(32, 7).toString('base64');
    expect(() =>
      loadEnv('worker', {
        DATABASE_URL_APP: 'postgres://lp_app:x@localhost:5432/loyalty',
        OBJECT_STORE_PROVIDER: 'r2',
      }),
    ).toThrow(/R2_ENDPOINT/);

    expect(
      loadEnv('api-platform', {
        SURFACE: 'platform',
        DATABASE_URL_PLATFORM: 'postgres://lp_platform:x@localhost:5432/loyalty',
        ADMIN_ORIGIN: 'https://admin.example.com',
        CSRF_SECRET: KEY,
        MFA_ENCRYPTION_KEY_V1: KEY,
        OBJECT_STORE_PROVIDER: 'r2',
        R2_ENDPOINT: 'https://acc.r2.cloudflarestorage.com',
        R2_BUCKET: 'perkorva-prod',
        R2_ACCESS_KEY_ID: 'id',
        R2_SECRET_ACCESS_KEY: 'sec',
      }).OBJECT_STORE_PROVIDER,
    ).toBe('r2');
  });
});
