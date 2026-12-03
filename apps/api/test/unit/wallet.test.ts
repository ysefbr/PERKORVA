import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { EnvError, loadEnv } from '../../src/config/env.js';
import { addressLine } from '../../src/modules/wallet/pass-content.js';
import { issueTicket, readTicket } from '../../src/modules/wallet/passes.service.js';
import { passImages } from '../../src/modules/wallet/providers/apple/images.js';
import { appleAuthToken } from '../../src/modules/wallet/providers/apple/apple-provider.js';
import { progressText } from '../../src/modules/wallet/providers/wallet-provider.js';

/** Wallet helpers: download tickets (§4.4), auth tokens (§18.9), images, labels, configuration. */
const KEY = Buffer.alloc(32, 4);
const CRED = '01900000-0000-7000-8000-0000000000aa';

describe('Apple download tickets', () => {
  it('round-trip within 60 seconds; expired, forged and malformed tickets refused', () => {
    const now = new Date('2026-12-03T10:00:00Z');
    const t = issueTicket(KEY, CRED, now);
    expect(readTicket(KEY, t, new Date(now.getTime() + 59_000))).toEqual({ credentialId: CRED });
    expect(readTicket(KEY, t, new Date(now.getTime() + 61_000))).toBe('expired');
    expect(readTicket(Buffer.alloc(32, 5), t, now)).toBe('invalid');
    expect(readTicket(KEY, 'not a ticket', now)).toBe('invalid');
    const [, exp, mac] = Buffer.from(t, 'base64url').toString().split('.');
    const other = Buffer.from(`01900000-0000-7000-8000-0000000000bb.${exp}.${mac}`).toString('base64url');
    expect(readTicket(KEY, other, now)).toBe('invalid'); // the MAC binds the credential
  });
});

describe('Apple authentication token', () => {
  it('is 43 base64url characters, per pass and per key version', () => {
    const keys = new Map([
      [1, Buffer.alloc(32, 1)],
      [2, Buffer.alloc(32, 2)],
    ]);
    const a = appleAuthToken({ authKeys: keys }, 1, 'pass-a');
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(appleAuthToken({ authKeys: keys }, 1, 'pass-b')).not.toBe(a);
    expect(appleAuthToken({ authKeys: keys }, 2, 'pass-a')).not.toBe(a);
    expect(() => appleAuthToken({ authKeys: keys }, 3, 'pass-a')).toThrow(/not configured/);
  });
});

describe('pass images', () => {
  it('are valid RGBA PNGs at the Apple sizes', () => {
    const images = passImages();
    for (const [name, size] of [
      ['icon.png', 29],
      ['icon@2x.png', 58],
      ['icon@3x.png', 87],
      ['logo@3x.png', 150],
    ] as const) {
      const png = images[name];
      expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([size, size, 6]);
      const idat = png.indexOf('IDAT');
      const raw = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
      expect(raw.length).toBe((size * 4 + 1) * size);
    }
  });
});

describe('labels', () => {
  it('progress uses the tenant unit label; addresses print in a fixed order', () => {
    const c = { progress: { earned: 7, required: 10, unitSingular: 'wash', unitPlural: 'washes', display: 'dots' as const } };
    expect(progressText(c as never)).toBe('7 / 10 washes');
    expect(progressText({ progress: { ...c.progress, required: 1, earned: 0 } } as never)).toBe('0 / 1 wash');
    expect(progressText({ progress: null } as never)).toBeNull();
    expect(addressLine({ city: 'Tunis', line1: '12 Rue de Marseille', postalCode: '1000', governorate: 'Tunis' })).toBe('12 Rue de Marseille, 1000 Tunis, Tunis');
    expect(addressLine(null)).toBeNull();
  });
});

describe('wallet configuration (env)', () => {
  const base = {
    SURFACE: 'tenant',
    DATABASE_URL_APP: 'postgres://lp_app:x@localhost:5432/db',
    APP_ORIGIN: 'https://app.example.com',
    PUBLIC_APP_URL: 'https://app.example.com',
    CSRF_SECRET: Buffer.alloc(32, 1).toString('base64'),
    MFA_ENCRYPTION_KEY_V1: Buffer.alloc(32, 2).toString('base64'),
    TOKEN_PEPPER_V1: Buffer.alloc(32, 3).toString('base64'),
    QR_DERIVATION_KEY_V1: Buffer.alloc(32, 4).toString('base64'),
    CARD_APP_URL: 'https://card.example.com',
  };
  const issues = (env: Record<string, string>) => {
    try {
      loadEnv('api-tenant', env);
      return [];
    } catch (e) {
      return (e as EnvError).issues;
    }
  };
  it('no provider is valid; a partial Apple configuration is not', () => {
    expect(issues(base)).toEqual([]);
    const partial = issues({ ...base, APPLE_PASS_TYPE_ID: 'pass.com.example.loyalty' });
    expect(partial.some((i) => i.startsWith('APPLE_TEAM_ID'))).toBe(true);
    expect(partial.some((i) => i.startsWith('WALLET_TICKET_KEY'))).toBe(true);
  });
  it('fake providers are refused in production', () => {
    expect(issues({ ...base, APP_ENV: 'production', TURNSTILE_SECRET_KEY: 'x', WALLET_PROVIDERS: 'fake' }).some((i) => i.startsWith('WALLET_PROVIDERS'))).toBe(true);
  });
});
