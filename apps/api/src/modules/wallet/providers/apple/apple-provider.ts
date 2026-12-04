import { X509Certificate } from 'node:crypto';
import http2 from 'node:http2';
import { PKPass } from 'passkit-generator';
import { hmacSha256 } from '../../../../core/crypto/crypto.js';
import type { PassContent } from '../../pass-content.js';
import {
  expiryText,
  fill,
  PASS_LABELS,
  PermanentWalletError,
  progressText,
  type Availability,
  type CreatedPass,
  type SyncResult,
  type TenantCtx,
  type WalletPassRow,
  type WalletProvider,
} from '../wallet-provider.js';
import { passImages } from './images.js';

/**
 * Apple Wallet adapter (plan §18.9): `.pkpass` build and signing with `passkit-generator`, APNs pushes
 * over HTTP/2 with the Pass Type ID certificate as TLS client certificate. Certificates and keys come
 * from secrets at boot (EXT-01); nothing here touches the database.
 */
export interface AppleConfig {
  passTypeId: string;
  teamId: string;
  /** PEM strings. */
  signerCert: string;
  signerKey: string;
  signerKeyPassphrase?: string;
  wwdr: string;
  /** APPLE_PASS_AUTH_KEY_v (§18.9 authenticationToken). */
  authKeys: ReadonlyMap<number, Buffer>;
  authKeyVersion: number;
  /** `https://api.DOMAIN/api/v1/wallet/apple`. */
  webServiceUrl: string;
  /** `https://api.push.apple.com` (tests: a local HTTP/2 server). */
  apnsOrigin: string;
  /** Extra CA for the APNs origin (tests only). */
  apnsCa?: string;
  productName: string;
  assetsDir?: string;
  apnsTimeoutMs?: number;
}

/** `base64url(HMAC(APPLE_PASS_AUTH_KEY_v, "apple_auth:" ‖ pass.id))`: 43 characters (§18.9). */
export function appleAuthToken(cfg: Pick<AppleConfig, 'authKeys'>, version: number, passId: string): string {
  const key = cfg.authKeys.get(version);
  if (!key) throw new Error(`APPLE_PASS_AUTH_KEY v${version} is not configured`);
  return hmacSha256(key, `apple_auth:${passId}`).toString('base64url');
}

function tokenVersion(cfg: Pick<AppleConfig, 'authKeys' | 'authKeyVersion'>, pass: { auth_key_version: number | null; pending_auth_key_version?: number | null }): number {
  const v = pass.pending_auth_key_version ?? pass.auth_key_version ?? cfg.authKeyVersion;
  return cfg.authKeys.has(v) ? v : cfg.authKeyVersion;
}

const PLATFORM_COLORS = { bg: 'rgb(15, 118, 110)', fg: 'rgb(255, 255, 255)', label: 'rgb(204, 251, 241)' };
function rgb(hex: string): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((x) => x + x).join('') : h.slice(0, 6);
  const n = parseInt(full, 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

/** pass.json for a store card (§18.9 field table). Labels are keys localized through pass.strings. */
export function passJson(cfg: AppleConfig, pass: Pick<WalletPassRow, 'id' | 'serial_number' | 'auth_key_version'> & Partial<Pick<WalletPassRow, 'pending_auth_key_version'>>, c: PassContent): Record<string, unknown> {
  const L = PASS_LABELS[c.locale];
  const colors = c.tenant.colors ? { bg: rgb(c.tenant.colors.bg), fg: rgb(c.tenant.colors.fg), label: rgb(c.tenant.colors.label) } : PLATFORM_COLORS;
  const voided = c.state === 'voided';
  const progress = progressText(c);
  const primary = voided ? L.voided : (c.reward.nextRewardText ?? '—');
  const back: Record<string, string>[] = [];
  if (c.tenant.address) back.push({ key: 'address', label: 'address', value: c.tenant.address });
  if (c.tenant.phone) back.push({ key: 'phone', label: 'phone', value: c.tenant.phone });
  if (c.progress && c.reward.nextRewardText) back.push({ key: 'terms', label: 'terms', value: `${c.progress.required} ${c.progress.unitPlural} = ${c.reward.nextRewardText}` });
  back.push({ key: 'powered', value: fill(L.poweredBy, { product: cfg.productName }) });
  return {
    formatVersion: 1,
    passTypeIdentifier: cfg.passTypeId,
    teamIdentifier: cfg.teamId,
    serialNumber: pass.serial_number,
    organizationName: c.tenant.name,
    description: fill(L.description, { business: c.tenant.name }),
    logoText: c.tenant.name,
    backgroundColor: colors.bg,
    foregroundColor: colors.fg,
    labelColor: colors.label,
    // During a key rotation the pass carries the NEW token (pending until the device first uses it). A
    // pass whose key was retired (e.g. a revoked pass being voided) gets a current-key token.
    authenticationToken: appleAuthToken(cfg, tokenVersion(cfg, pass), pass.id),
    webServiceURL: cfg.webServiceUrl,
    sharingProhibited: true,
    ...(voided ? { voided: true } : {}),
    storeCard: {
      headerFields: [{ key: 'progress', label: 'progress', value: progress ?? '—', changeMessage: '%@' }],
      primaryFields: [{ key: 'reward', label: 'reward', value: primary, changeMessage: '%@' }],
      secondaryFields: [
        { key: 'member', label: 'member', value: c.customer.firstName },
        { key: 'code', label: 'memberCode', value: c.customer.memberCode },
      ],
      auxiliaryFields: voided
        ? []
        : [
            { key: 'available', label: 'available', value: String(c.reward.availableCount) },
            { key: 'expiry', label: 'expiry', value: expiryText(c.reward.nextExpiry, c.locale) ?? '—' },
          ],
      backFields: back,
    },
    ...(c.qrValue ? { barcodes: [{ format: 'PKBarcodeFormatQR', message: c.qrValue, messageEncoding: 'iso-8859-1', altText: c.customer.memberCode }] } : {}),
    ...(c.tenant.locations.length ? { locations: c.tenant.locations.slice(0, 10).map((l) => ({ latitude: l.lat, longitude: l.lng })) } : {}),
  };
}

/** Signed `.pkpass` (ZIP: pass.json, manifest.json, signature, images, *.lproj/pass.strings). */
export function buildPkpass(cfg: AppleConfig, pass: Pick<WalletPassRow, 'id' | 'serial_number' | 'auth_key_version'> & Partial<Pick<WalletPassRow, 'pending_auth_key_version'>>, c: PassContent): Buffer {
  const files: Record<string, Buffer> = { 'pass.json': Buffer.from(JSON.stringify(passJson(cfg, pass, c))) };
  for (const [name, bytes] of Object.entries(passImages(cfg.assetsDir))) files[name] = bytes;
  try {
    const pk = new PKPass(files, { wwdr: cfg.wwdr, signerCert: cfg.signerCert, signerKey: cfg.signerKey, ...(cfg.signerKeyPassphrase ? { signerKeyPassphrase: cfg.signerKeyPassphrase } : {}) });
    for (const lang of ['fr', 'ar', 'en'] as const) {
      const L = PASS_LABELS[lang];
      pk.localize(lang, {
        progress: L.progress,
        reward: L.reward,
        member: L.member,
        memberCode: L.memberCode,
        available: L.available,
        expiry: L.expiry,
        address: L.address,
        phone: L.phone,
        terms: L.terms,
      });
    }
    return pk.getAsBuffer();
  } catch (err) {
    throw new PermanentWalletError(`pkpass build failed: ${(err as Error).message}`);
  }
}

/** One APNs push result. */
interface PushResult {
  status: number;
  reason?: string;
  retryAfterSec?: number;
}

/** HTTP/2 APNs client with the pass certificate; one session reused across pushes. */
export class ApnsClient {
  private session: http2.ClientHttp2Session | undefined;
  constructor(private readonly cfg: Pick<AppleConfig, 'apnsOrigin' | 'apnsCa' | 'signerCert' | 'signerKey' | 'signerKeyPassphrase' | 'passTypeId' | 'apnsTimeoutMs'>) {}

  private connect(): http2.ClientHttp2Session {
    if (this.session && !this.session.closed && !this.session.destroyed) return this.session;
    const s = http2.connect(this.cfg.apnsOrigin, {
      cert: this.cfg.signerCert,
      key: this.cfg.signerKey,
      ...(this.cfg.signerKeyPassphrase ? { passphrase: this.cfg.signerKeyPassphrase } : {}),
      ...(this.cfg.apnsCa ? { ca: this.cfg.apnsCa } : {}),
    });
    s.on('error', () => {
      if (this.session === s) this.session = undefined;
    });
    s.on('close', () => {
      if (this.session === s) this.session = undefined;
    });
    s.unref();
    this.session = s;
    return s;
  }

  /** `POST /3/device/{token}`, `apns-topic: {passTypeIdentifier}`, body `{}` (§18.9). */
  push(token: string): Promise<PushResult> {
    return new Promise((resolve) => {
      let s: http2.ClientHttp2Session;
      try {
        s = this.connect();
      } catch (err) {
        resolve({ status: 0, reason: (err as Error).message });
        return;
      }
      const req = s.request({ ':method': 'POST', ':path': `/3/device/${token}`, 'apns-topic': this.cfg.passTypeId, 'content-type': 'application/json' });
      let status = 0;
      let retryAfter: number | undefined;
      const chunks: Buffer[] = [];
      req.setTimeout(this.cfg.apnsTimeoutMs ?? 10_000, () => req.close(http2.constants.NGHTTP2_CANCEL));
      req.on('response', (h) => {
        status = Number(h[':status'] ?? 0);
        const ra = Number(h['retry-after']);
        if (Number.isFinite(ra) && ra > 0) retryAfter = ra;
      });
      req.on('data', (d: Buffer) => chunks.push(d));
      req.on('error', (err) => resolve({ status: 0, reason: err.message }));
      req.on('close', () => {
        let reason: string | undefined;
        try {
          reason = chunks.length ? (JSON.parse(Buffer.concat(chunks).toString()) as { reason?: string }).reason : undefined;
        } catch {
          reason = undefined;
        }
        resolve({ status, ...(reason ? { reason } : {}), ...(retryAfter ? { retryAfterSec: retryAfter } : {}) });
      });
      req.end('{}');
    });
  }

  close(): void {
    this.session?.close();
    this.session = undefined;
  }
}

export class AppleWalletProvider implements WalletProvider {
  readonly id = 'apple' as const;
  readonly apns: ApnsClient;
  private readonly expiresAt: Date | null;

  constructor(readonly cfg: AppleConfig) {
    this.apns = new ApnsClient(cfg);
    let expires: Date | null = null;
    try {
      expires = new Date(new X509Certificate(cfg.signerCert).validTo);
    } catch {
      expires = null;
    }
    this.expiresAt = expires;
  }

  certificateExpiresAt(): Date | null {
    return this.expiresAt;
  }

  async isAvailable(): Promise<Availability> {
    if (!this.expiresAt) return { ok: false, reason: 'not_configured' };
    if (this.expiresAt.getTime() <= Date.now()) return { ok: false, reason: 'certificate_expired' };
    return { ok: true };
  }

  async ensureTenantResources(): Promise<SyncResult> {
    return { outcome: 'success' };
  }

  async createPass(_ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<CreatedPass> {
    return { kind: 'pkpass', bytes: buildPkpass(this.cfg, pass, c) };
  }

  /** Push "something changed" to every registered device; each device then fetches the pass. */
  async syncPass(ctx: TenantCtx): Promise<SyncResult> {
    const devices = ctx.devices ?? [];
    const remove: string[] = [];
    let retry: { httpStatus: number; error: string; retryAfterSec?: number; credentials?: boolean } | null = null;
    for (const d of devices) {
      const r = await this.apns.push(d.pushToken);
      if (r.status === 200) continue;
      if (r.status === 410 || (r.status === 400 && r.reason === 'BadDeviceToken')) {
        remove.push(d.id);
        continue;
      }
      if (r.status === 403) {
        retry = { httpStatus: 403, error: `APNs refused the certificate: ${r.reason ?? 'forbidden'}`, credentials: true };
        continue;
      }
      if (r.status === 400) return { outcome: 'permanent_failure', httpStatus: 400, error: `APNs: ${r.reason ?? 'bad request'}`, removeDevices: remove };
      // 429, 5xx, timeouts and connection errors.
      retry ??= { httpStatus: r.status, error: `APNs ${r.status || 'network'}: ${r.reason ?? 'unavailable'}`, ...(r.retryAfterSec ? { retryAfterSec: r.retryAfterSec } : {}) };
    }
    if (retry) return { outcome: 'retry', ...retry, removeDevices: remove };
    return { outcome: 'success', ...(devices.length ? { httpStatus: 200 } : {}), removeDevices: remove };
  }

  /** The device fetches the voided pass after the push (the pass row is already revoked). */
  invalidate(ctx: TenantCtx): Promise<SyncResult> {
    return this.syncPass(ctx);
  }
}
