import { describe, expect, it } from 'vitest';
import { EnvError, loadEnv } from '../../src/config/env.js';

const APP = 'postgres://lp_app:x@localhost:5432/loyalty';
const PLATFORM = 'postgres://lp_platform:x@localhost:5432/loyalty';
const OWNER = 'postgres://lp_owner:x@localhost:5432/loyalty';
const KEY = Buffer.alloc(32, 7).toString('base64');

const tenantEnv = {
  SURFACE: 'tenant',
  DATABASE_URL_APP: APP,
  APP_ORIGIN: 'https://app.example.com',
  PUBLIC_APP_URL: 'https://app.example.com',
  CSRF_SECRET: KEY,
  MFA_ENCRYPTION_KEY_V1: KEY,
  TOKEN_PEPPER_V1: KEY,
  QR_DERIVATION_KEY_V1: KEY,
  CARD_APP_URL: 'https://card.example.com',
};
const platformEnv = {
  SURFACE: 'platform',
  DATABASE_URL_PLATFORM: PLATFORM,
  ADMIN_ORIGIN: 'https://admin.example.com',
  CSRF_SECRET: KEY,
  MFA_ENCRYPTION_KEY_V1: KEY,
};

describe('loadEnv — credential separation (plan §3.1, §5.9, §27.3)', () => {
  it('accepts a valid tenant API environment with defaults', () => {
    expect(loadEnv('api-tenant', tenantEnv)).toMatchObject({ PORT: 3000, APP_ENV: 'development', EMAIL_MODE: 'log' });
  });

  it('accepts a valid platform API environment', () => {
    expect(loadEnv('api-platform', platformEnv)).toMatchObject({ PORT: 3001 });
  });

  it('refuses platform credentials in the tenant API', () => {
    expect(() => loadEnv('api-tenant', { ...tenantEnv, DATABASE_URL_PLATFORM: PLATFORM })).toThrow(
      /DATABASE_URL_PLATFORM must not be set/,
    );
  });

  it('refuses platform and owner credentials in the worker', () => {
    expect(() => loadEnv('worker', { DATABASE_URL_APP: APP, DATABASE_URL_PLATFORM: PLATFORM })).toThrow(EnvError);
    expect(() => loadEnv('worker', { DATABASE_URL_APP: APP, DATABASE_URL_OWNER: OWNER })).toThrow(EnvError);
  });

  it('refuses tenant app credentials in the platform API', () => {
    expect(() => loadEnv('api-platform', { ...platformEnv, DATABASE_URL_APP: APP })).toThrow(/DATABASE_URL_APP must not be set/);
  });

  it('reports missing and malformed values', () => {
    try {
      loadEnv('worker', { DATABASE_URL_APP: 'mysql://nope', LOG_LEVEL: 'loud' });
      expect.unreachable();
    } catch (err) {
      const issues = (err as EnvError).issues.join('\n');
      expect(issues).toMatch(/DATABASE_URL_APP/);
      expect(issues).toMatch(/LOG_LEVEL/);
    }
  });

  it('requires a real Turnstile secret in staging and production only (EXT-11)', () => {
    expect(() => loadEnv('api-tenant', { ...tenantEnv, APP_ENV: 'production' })).toThrow(/TURNSTILE_SECRET_KEY/);
    expect(loadEnv('api-tenant', { ...tenantEnv, APP_ENV: 'staging', TURNSTILE_SECRET_KEY: 'secret' }).TURNSTILE_SECRET_KEY).toBe('secret');
    expect(loadEnv('api-tenant', tenantEnv).TURNSTILE_SECRET_KEY).toBeUndefined();
  });

  it('refuses the fake payment gateway in production (ADR 0012)', () => {
    expect(() => loadEnv('api-tenant', { ...tenantEnv, APP_ENV: 'production', TURNSTILE_SECRET_KEY: 's', PAYMENT_PROVIDER: 'fake' })).toThrow(/PAYMENT_PROVIDER/);
    expect(loadEnv('api-tenant', { ...tenantEnv, PAYMENT_PROVIDER: 'fake' }).PAYMENT_PROVIDER).toBe('fake');
    expect(loadEnv('api-tenant', tenantEnv).PAYMENT_PROVIDER).toBe('none');
  });

  it('requires SURFACE to match the process kind', () => {
    expect(() => loadEnv('api-tenant', { ...tenantEnv, SURFACE: 'platform' })).toThrow(EnvError);
  });

  it('refuses to default APP_ENV to development when NODE_ENV=production', () => {
    expect(() => loadEnv('api-tenant', { ...tenantEnv, NODE_ENV: 'production' })).toThrow(/APP_ENV: required when NODE_ENV=production/);
    expect(loadEnv('api-tenant', { ...tenantEnv, NODE_ENV: 'production', APP_ENV: 'production', TURNSTILE_SECRET_KEY: 's' }).TRUST_PROXY_HOPS).toBe(1);
  });

  it('requires an exact origin (no path, no trailing slash) and 32-byte secrets', () => {
    expect(() => loadEnv('api-tenant', { ...tenantEnv, APP_ORIGIN: 'https://app.example.com/' })).toThrow(/APP_ORIGIN/);
    expect(() => loadEnv('api-tenant', { ...tenantEnv, CSRF_SECRET: Buffer.alloc(16).toString('base64') })).toThrow(
      /CSRF_SECRET/,
    );
  });

  it('validates EMAIL_MODE=resend across tenant, platform, and worker processes', () => {
    expect(() => loadEnv('api-tenant', { ...tenantEnv, EMAIL_MODE: 'resend' })).toThrow(/RESEND_API_KEY/);
    expect(() => loadEnv('api-platform', { ...platformEnv, EMAIL_MODE: 'resend', RESEND_API_KEY: 're_123' })).toThrow(/EMAIL_FROM/);
    expect(() =>
      loadEnv('worker', { DATABASE_URL_APP: APP, EMAIL_MODE: 'resend', RESEND_API_KEY: 're_123', EMAIL_FROM: 'not-an-email' }),
    ).toThrow(/EMAIL_FROM/);
    expect(() => loadEnv('api-platform', { ...platformEnv, APP_ENV: 'production', EMAIL_MODE: 'file' })).toThrow(/EMAIL_MODE/);

    const ok = loadEnv('api-tenant', {
      ...tenantEnv,
      APP_ENV: 'production',
      TURNSTILE_SECRET_KEY: 'secret',
      EMAIL_MODE: 'resend',
      RESEND_API_KEY: 're_live_key',
      EMAIL_FROM: 'PERKORVA <noreply@perkorva.com>',
    });
    expect(ok.EMAIL_MODE).toBe('resend');
    expect(ok.EMAIL_FROM).toBe('PERKORVA <noreply@perkorva.com>');
    expect(ok.RESEND_API_ORIGIN).toBe('https://api.resend.com');
  });
});

describe('key rings (§12.4 rotation)', () => {
  const K2 = Buffer.alloc(32, 8).toString('base64');
  it('reads every version; the highest is current unless _CURRENT says otherwise', () => {
    const env = loadEnv('api-tenant', { ...tenantEnv, TOKEN_PEPPER_V2: K2 });
    expect([...env.keyRings.TOKEN_PEPPER!.keys.keys()]).toEqual([1, 2]);
    expect(env.keyRings.TOKEN_PEPPER!.current).toBe(2);
    expect(loadEnv('api-tenant', { ...tenantEnv, TOKEN_PEPPER_V2: K2, TOKEN_PEPPER_CURRENT: '1' }).keyRings.TOKEN_PEPPER!.current).toBe(1);
  });
  it('allows retiring V1 and refuses a missing ring, a short key or a _CURRENT that is not set', () => {
    const { TOKEN_PEPPER_V1: _v1, ...withoutV1 } = tenantEnv;
    expect(loadEnv('api-tenant', { ...withoutV1, TOKEN_PEPPER_V2: K2 }).keyRings.TOKEN_PEPPER!.current).toBe(2);
    expect(() => loadEnv('api-tenant', withoutV1)).toThrow(/TOKEN_PEPPER_V1: required/);
    expect(() => loadEnv('api-tenant', { ...tenantEnv, TOKEN_PEPPER_V2: 'c2hvcnQ=' })).toThrow(/TOKEN_PEPPER_V2: must be base64/);
    expect(() => loadEnv('api-tenant', { ...tenantEnv, TOKEN_PEPPER_CURRENT: '3' })).toThrow(/TOKEN_PEPPER_CURRENT/);
  });
  it('the worker needs both token rings only for wallet jobs', () => {
    expect(loadEnv('worker', { DATABASE_URL_APP: APP }).keyRings).toEqual({});
    expect(() => loadEnv('worker', { DATABASE_URL_APP: APP, WALLET_PROVIDERS: 'fake' })).toThrow(/required for wallet jobs/);
  });
});
