import { createSign } from 'node:crypto';
import { JWT } from 'google-auth-library';
import type { PassContent } from '../../pass-content.js';
import {
  expiryText,
  PASS_LABELS,
  type Availability,
  type CreatedPass,
  type SyncResult,
  type TenantCtx,
  type WalletPassRow,
  type WalletProvider,
} from '../wallet-provider.js';

/**
 * Google Wallet adapter (plan §18.10): LoyaltyClass per tenant, LoyaltyObject per pass, save link with
 * an RS256 JWT. The OAuth access token comes from `google-auth-library` (cached until expiry); the
 * REST calls use fetch. Objects are addressed only through ids stored in tenant-scoped rows.
 */
export interface TokenSource {
  token(): Promise<string>;
}

export interface GoogleConfig {
  issuerId: string;
  serviceAccount: { client_email: string; private_key: string };
  /** `https://walletobjects.googleapis.com` (tests: a local server). */
  apiOrigin: string;
  /** `https://card.DOMAIN`: the only origin allowed to show the save button. */
  cardOrigin: string;
  /** Public HTTPS image on `assets.DOMAIN` (Google requires a program logo). */
  programLogoUrl: string;
  issuerName: string;
  tokenSource?: TokenSource;
  timeoutMs?: number;
}

const SCOPE = 'https://www.googleapis.com/auth/wallet_object.issuer';

export class ServiceAccountTokenSource implements TokenSource {
  private readonly client: JWT;
  constructor(sa: GoogleConfig['serviceAccount']) {
    this.client = new JWT({ email: sa.client_email, key: sa.private_key, scopes: [SCOPE] });
  }
  async token(): Promise<string> {
    const { token } = await this.client.getAccessToken();
    if (!token) throw new Error('Google OAuth returned no access token');
    return token;
  }
}

export const classIdFor = (issuerId: string, tenantId: string) => `${issuerId}.tenant_${tenantId.replace(/-/g, '')}`;
export const objectIdFor = (issuerId: string, serial: string) => `${issuerId}.pass_${serial.replace(/-/g, '')}`;

/** Save JWT (§18.10 step 2): `aud: google`, `typ: savetowallet`, `origins: [card origin]`. */
export function saveJwt(cfg: Pick<GoogleConfig, 'serviceAccount' | 'cardOrigin'>, objectId: string, now = new Date()): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = enc({ alg: 'RS256', typ: 'JWT' });
  const body = enc({
    iss: cfg.serviceAccount.client_email,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(now.getTime() / 1000),
    origins: [cfg.cardOrigin],
    payload: { loyaltyObjects: [{ id: objectId }] },
  });
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(cfg.serviceAccount.private_key).toString('base64url');
  return `${head}.${body}.${sig}`;
}

const cap = (s: string) => (s ? s[0]!.toLocaleUpperCase() + s.slice(1) : s);

/** LoyaltyClass resource (per tenant). */
export function classResource(cfg: GoogleConfig, c: PassContent): Record<string, unknown> {
  return {
    id: classIdFor(cfg.issuerId, c.tenant.id),
    issuerName: cfg.issuerName,
    programName: c.tenant.name,
    programLogo: { sourceUri: { uri: cfg.programLogoUrl }, contentDescription: { defaultValue: { language: c.locale, value: c.tenant.name } } },
    reviewStatus: 'UNDER_REVIEW',
    countryCode: 'TN',
    ...(c.tenant.colors ? { hexBackgroundColor: c.tenant.colors.bg } : {}),
    ...(c.tenant.locations.length ? { locations: c.tenant.locations.slice(0, 10).map((l) => ({ latitude: l.lat, longitude: l.lng })) } : {}),
  };
}

/**
 * LoyaltyObject resource (per pass) with ABSOLUTE values, so a PATCH always sends the current state.
 * `loyaltyPoints` shows progress ("7 / 10" with the tenant's unit label), never a spendable balance.
 */
export function objectResource(cfg: GoogleConfig, pass: Pick<WalletPassRow, 'serial_number'>, c: PassContent): Record<string, unknown> {
  const L = PASS_LABELS[c.locale];
  const voided = c.state === 'voided';
  const modules = [
    { id: 'reward', header: L.reward, body: voided ? L.voided : (c.reward.nextRewardText ?? '—') },
    ...(!voided && c.reward.nextExpiry ? [{ id: 'expiry', header: L.expiry, body: expiryText(c.reward.nextExpiry, c.locale)! }] : []),
  ];
  return {
    id: objectIdFor(cfg.issuerId, pass.serial_number),
    classId: classIdFor(cfg.issuerId, c.tenant.id),
    state: voided ? 'INACTIVE' : 'ACTIVE',
    accountName: c.customer.firstName,
    accountId: c.customer.memberCode,
    loyaltyPoints: c.progress
      ? { label: cap(c.progress.unitPlural), balance: { string: `${c.progress.earned} / ${c.progress.required}` } }
      : { label: L.progress, balance: { string: '—' } },
    secondaryLoyaltyPoints: { label: L.rewards, balance: { int: c.reward.availableCount } },
    barcode: c.qrValue ? { type: 'QR_CODE', value: c.qrValue, alternateText: c.customer.memberCode } : null,
    textModulesData: modules,
  };
}

interface HttpResult {
  status: number;
  retryAfterSec?: number;
  error?: string;
}

export class GoogleWalletProvider implements WalletProvider {
  readonly id = 'google' as const;
  private readonly tokens: TokenSource;

  constructor(readonly cfg: GoogleConfig) {
    this.tokens = cfg.tokenSource ?? new ServiceAccountTokenSource(cfg.serviceAccount);
  }

  async isAvailable(): Promise<Availability> {
    return this.cfg.issuerId && this.cfg.serviceAccount.client_email ? { ok: true } : { ok: false, reason: 'not_configured' };
  }

  private async call(method: 'POST' | 'PATCH', path: string, body: unknown): Promise<HttpResult> {
    let token: string;
    try {
      token = await this.tokens.token();
    } catch (err) {
      return { status: 401, error: `OAuth: ${(err as Error).message}` };
    }
    try {
      const res = await fetch(`${this.cfg.apiOrigin}/walletobjects/v1/${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 10_000),
      });
      const ra = Number(res.headers.get('retry-after'));
      const text = res.ok ? '' : (await res.text()).slice(0, 300);
      return { status: res.status, ...(Number.isFinite(ra) && ra > 0 ? { retryAfterSec: ra } : {}), ...(text ? { error: text } : {}) };
    } catch (err) {
      return { status: 0, error: (err as Error).message };
    }
  }

  private toResult(r: HttpResult, what: string): SyncResult {
    if (r.status >= 200 && r.status < 300) return { outcome: 'success', httpStatus: r.status };
    const error = `${what} ${r.status || 'network'}: ${r.error ?? ''}`.trim();
    if (r.status === 401 || r.status === 403) return { outcome: 'retry', httpStatus: r.status, error, credentials: true };
    if (r.status === 0 || r.status === 429 || r.status >= 500) return { outcome: 'retry', httpStatus: r.status, error, ...(r.retryAfterSec ? { retryAfterSec: r.retryAfterSec } : {}) };
    return { outcome: 'permanent_failure', httpStatus: r.status, error };
  }

  /** Class insert; `409` → patch (§18.10 save flow step 1). */
  async ensureTenantResources(_ctx: TenantCtx, c: PassContent): Promise<SyncResult & { externalId?: string }> {
    const resource = classResource(this.cfg, c);
    let r = await this.call('POST', 'loyaltyClass', resource);
    if (r.status === 409) r = await this.call('PATCH', `loyaltyClass/${encodeURIComponent(String(resource.id))}`, resource);
    return { ...this.toResult(r, 'loyaltyClass'), externalId: String(resource.id) };
  }

  /** Object insert (`409` → patch), then the save link. */
  async createPass(_ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<CreatedPass> {
    const resource = objectResource(this.cfg, pass, c);
    let r = await this.call('POST', 'loyaltyObject', resource);
    if (r.status === 409) r = await this.call('PATCH', `loyaltyObject/${encodeURIComponent(String(resource.id))}`, resource);
    const result = this.toResult(r, 'loyaltyObject');
    if (result.outcome !== 'success') throw new Error(result.error);
    return { kind: 'save_url', url: `https://pay.google.com/gp/v/save/${saveJwt(this.cfg, String(resource.id))}` };
  }

  /** PATCH with absolute values; `404` → re-insert from current content (§18.8). */
  async syncPass(_ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<SyncResult> {
    const resource = objectResource(this.cfg, pass, c);
    let r = await this.call('PATCH', `loyaltyObject/${encodeURIComponent(String(resource.id))}`, resource);
    if (r.status === 404) {
      r = await this.call('POST', 'loyaltyObject', resource);
      if (r.status === 409) r = await this.call('PATCH', `loyaltyObject/${encodeURIComponent(String(resource.id))}`, resource);
    }
    return this.toResult(r, 'loyaltyObject');
  }

  /** `state: INACTIVE`; an object Google never stored needs nothing. */
  async invalidate(_ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<SyncResult> {
    const id = objectIdFor(this.cfg.issuerId, pass.serial_number);
    const r = await this.call('PATCH', `loyaltyObject/${encodeURIComponent(id)}`, { ...objectResource(this.cfg, pass, { ...c, state: 'voided', qrValue: null }), state: 'INACTIVE' });
    if (r.status === 404) return { outcome: 'success', httpStatus: 404 };
    return this.toResult(r, 'loyaltyObject');
  }
}
