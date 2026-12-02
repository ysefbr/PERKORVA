import type { SessionScope } from '../db/schema.js';

export type Surface = 'tenant' | 'platform';

/** Runtime security configuration of one HTTP surface (plan §4.1–§4.3). */
export interface AuthConfig {
  surface: Surface;
  scope: SessionScope;
  /** Exact Origin accepted for credentialed CORS and for every state-changing request. */
  allowedOrigin: string;
  cookieName: '__Host-lp_staff' | '__Host-lp_admin';
  csrfSecret: Buffer;
  mfaKeys: ReadonlyMap<number, Buffer>;
  mfaKeyVersion: number;
  idleSeconds: number;
  absoluteSeconds: number;
  /** Base URL of the web app used in email links (tenant surface only). */
  publicAppUrl?: string;
}

const DAY = 86_400;

export function tenantAuthConfig(o: {
  allowedOrigin: string;
  csrfSecret: Buffer;
  mfaKey: Buffer;
  publicAppUrl: string;
}): AuthConfig {
  return {
    surface: 'tenant',
    scope: 'tenant_app',
    allowedOrigin: o.allowedOrigin,
    cookieName: '__Host-lp_staff',
    csrfSecret: o.csrfSecret,
    mfaKeys: new Map([[1, o.mfaKey]]),
    mfaKeyVersion: 1,
    idleSeconds: 7 * DAY, // counter tablets stay signed in (§4.2)
    absoluteSeconds: 30 * DAY,
    publicAppUrl: o.publicAppUrl,
  };
}

export function platformAuthConfig(o: { allowedOrigin: string; csrfSecret: Buffer; mfaKey: Buffer }): AuthConfig {
  return {
    surface: 'platform',
    scope: 'platform',
    allowedOrigin: o.allowedOrigin,
    cookieName: '__Host-lp_admin',
    csrfSecret: o.csrfSecret,
    mfaKeys: new Map([[1, o.mfaKey]]),
    mfaKeyVersion: 1,
    idleSeconds: 30 * 60,
    absoluteSeconds: 8 * 3600,
  };
}
