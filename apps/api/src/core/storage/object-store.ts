import { createHash, createHmac } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

/**
 * Private object storage (plan §13.7 exports, §19.4 uploads). Production uses Cloudflare R2 (or any
 * S3-compatible private bucket); development and tests use a local directory with the same interface.
 */
export interface ObjectStore {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}

const KEY = /^[a-z0-9][a-z0-9/_.-]{0,250}$/;

function validateKey(key: string): string {
  if (!KEY.test(key) || key.includes('..')) throw new Error(`invalid object key: ${key}`);
  return key;
}

export class LocalObjectStore implements ObjectStore {
  private readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }
  private path(key: string): string {
    validateKey(key);
    const p = resolve(join(this.root, key));
    if (!p.startsWith(this.root + sep)) throw new Error('object key escapes the store');
    return p;
  }
  async put(key: string, body: Buffer): Promise<void> {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
  }
  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }
  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }
}

export interface S3Config {
  /** e.g. `https://<account_id>.r2.cloudflarestorage.com` */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Cloudflare R2 uses `auto`. */
  region?: string;
}

const sha256Hex = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest();

/**
 * S3-compatible object store (Cloudflare R2) signed with AWS Signature Version 4 over HTTPS fetch.
 */
export class S3ObjectStore implements ObjectStore {
  private readonly baseUrl: URL;
  private readonly bucket: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private readonly region: string;

  constructor(cfg: S3Config) {
    this.baseUrl = new URL(cfg.endpoint.replace(/\/$/, ''));
    this.bucket = cfg.bucket;
    this.accessKeyId = cfg.accessKeyId;
    this.secretAccessKey = cfg.secretAccessKey;
    this.region = cfg.region ?? 'auto';
  }

  private signedHeaders(method: 'GET' | 'PUT' | 'DELETE', key: string, payload: Buffer, extra: Record<string, string> = {}, now = new Date()): { url: string; headers: Record<string, string> } {
    validateKey(key);
    const encodedKey = key.split('/').map(encodeURIComponent).join('/');
    const basePath = this.baseUrl.pathname === '/' ? '' : this.baseUrl.pathname.replace(/\/$/, '');
    const canonicalUri = `${basePath}/${encodeURIComponent(this.bucket)}/${encodedKey}`;
    const url = `${this.baseUrl.origin}${canonicalUri}`;

    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(payload);

    const headers: Record<string, string> = {
      host: this.baseUrl.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      ...extra,
    };

    const sortedKeys = Object.keys(headers).map((k) => k.toLowerCase()).sort();
    const lowerMap = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v.trim()]));
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${lowerMap.get(k)}\n`).join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [method, canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
    const scope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');

    const kDate = hmac(`AWS4${this.secretAccessKey}`, dateStamp);
    const kRegion = hmac(kDate, this.region);
    const kService = hmac(kRegion, 's3');
    const kSigning = hmac(kService, 'aws4_request');
    const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    headers.authorization = `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return { url, headers };
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const { url, headers } = this.signedHeaders('PUT', key, body, { 'content-type': contentType });
    const res = await fetch(url, { method: 'PUT', headers, body: new Uint8Array(body), signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`S3 PUT ${key} failed: ${res.status} ${await res.text().catch(() => '')}`);
  }

  async get(key: string): Promise<Buffer | null> {
    const { url, headers } = this.signedHeaders('GET', key, Buffer.alloc(0));
    const res = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(10_000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`S3 GET ${key} failed: ${res.status} ${await res.text().catch(() => '')}`);
    return Buffer.from(await res.arrayBuffer());
  }

  async delete(key: string): Promise<void> {
    const { url, headers } = this.signedHeaders('DELETE', key, Buffer.alloc(0));
    const res = await fetch(url, { method: 'DELETE', headers, signal: AbortSignal.timeout(10_000) });
    if (res.status === 404) return;
    if (!res.ok) throw new Error(`S3 DELETE ${key} failed: ${res.status} ${await res.text().catch(() => '')}`);
  }
}

export interface ObjectStoreEnv {
  OBJECT_STORE_PROVIDER: 'local' | 'r2';
  OBJECT_STORE_DIR: string;
  R2_ENDPOINT?: string | undefined;
  R2_BUCKET?: string | undefined;
  R2_ACCESS_KEY_ID?: string | undefined;
  R2_SECRET_ACCESS_KEY?: string | undefined;
  R2_REGION: string;
}

export function objectStoreFromEnv(env: ObjectStoreEnv): ObjectStore {
  if (env.OBJECT_STORE_PROVIDER === 'r2') {
    if (!env.R2_ENDPOINT || !env.R2_BUCKET || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY) {
      throw new Error('R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are required when OBJECT_STORE_PROVIDER=r2');
    }
    return new S3ObjectStore({
      endpoint: env.R2_ENDPOINT,
      bucket: env.R2_BUCKET,
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      region: env.R2_REGION,
    });
  }
  return new LocalObjectStore(env.OBJECT_STORE_DIR);
}
