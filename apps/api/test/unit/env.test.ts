import { describe, expect, it } from 'vitest';
import { EnvError, loadEnv } from '../../src/config/env.js';

const APP = 'postgres://lp_app:x@localhost:5432/loyalty';
const PLATFORM = 'postgres://lp_platform:x@localhost:5432/loyalty';
const OWNER = 'postgres://lp_owner:x@localhost:5432/loyalty';

describe('loadEnv — credential separation (plan §3.1, §5.9, §27.3)', () => {
  it('accepts a valid tenant API environment with defaults', () => {
    const env = loadEnv('api-tenant', { SURFACE: 'tenant', DATABASE_URL_APP: APP });
    expect(env).toMatchObject({ PORT: 3000, APP_ENV: 'development', LOG_LEVEL: 'info' });
  });

  it('refuses platform credentials in the tenant API', () => {
    expect(() =>
      loadEnv('api-tenant', { SURFACE: 'tenant', DATABASE_URL_APP: APP, DATABASE_URL_PLATFORM: PLATFORM }),
    ).toThrow(/DATABASE_URL_PLATFORM must not be set/);
  });

  it('refuses platform and owner credentials in the worker', () => {
    expect(() => loadEnv('worker', { DATABASE_URL_APP: APP, DATABASE_URL_PLATFORM: PLATFORM })).toThrow(EnvError);
    expect(() => loadEnv('worker', { DATABASE_URL_APP: APP, DATABASE_URL_OWNER: OWNER })).toThrow(EnvError);
  });

  it('refuses tenant app credentials in the platform API', () => {
    expect(() =>
      loadEnv('api-platform', { SURFACE: 'platform', DATABASE_URL_PLATFORM: PLATFORM, DATABASE_URL_APP: APP }),
    ).toThrow(/DATABASE_URL_APP must not be set/);
  });

  it('reports missing and malformed values', () => {
    try {
      loadEnv('worker', { DATABASE_URL_APP: 'mysql://nope', LOG_LEVEL: 'loud' });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(EnvError);
      const issues = (err as EnvError).issues.join('\n');
      expect(issues).toMatch(/DATABASE_URL_APP/);
      expect(issues).toMatch(/LOG_LEVEL/);
    }
  });

  it('requires SURFACE to match the process kind', () => {
    expect(() => loadEnv('api-tenant', { SURFACE: 'platform', DATABASE_URL_APP: APP })).toThrow(EnvError);
  });
});
