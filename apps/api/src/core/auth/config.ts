import type { KeyRing } from '../crypto/key-rings.js';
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

/** MFA secrets are encrypted with `mfaKeys[mfaKeyVersion]`; older versions still decrypt (§12.4). */
type MfaKeys = { mfaKey: Buffer } | { mfaRing: KeyRing };
const mfa = (o: MfaKeys) => ('mfaRing' in o ? { mfaKeys: o.mfaRing.keys, mfaKeyVersion: o.mfaRing.current } : { mfaKeys: new Map([[1, o.mfaKey]]), mfaKeyVersion: 1 });

export function tenantAuthConfig(o: {
  allowedOrigin: string;
  csrfSecret: Buffer;
  publicAppUrl: string;
} & MfaKeys): AuthConfig {
  return {
    surface: 'tenant',
    scope: 'tenant_app',
    allowedOrigin: o.allowedOrigin,
    cookieName: '__Host-lp_staff',
    csrfSecret: o.csrfSecret,
    ...mfa(o),
    idleSeconds: 7 * DAY, // counter tablets stay signed in (§4.2)
    absoluteSeconds: 30 * DAY,
    publicAppUrl: o.publicAppUrl,
  };
}

export function platformAuthConfig(o: { allowedOrigin: string; csrfSecret: Buffer } & MfaKeys): AuthConfig {
  return {
    surface: 'platform',
    scope: 'platform',
    allowedOrigin: o.allowedOrigin,
    cookieName: '__Host-lp_admin',
    csrfSecret: o.csrfSecret,
    ...mfa(o),
    idleSeconds: 30 * 60,
    absoluteSeconds: 8 * 3600,
  };
}
