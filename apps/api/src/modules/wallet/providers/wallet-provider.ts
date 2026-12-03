import type { Selectable } from 'kysely';
import type { AppLocale } from '@lp/contracts';
import type { WalletPassesTable } from '../../../core/db/schema.js';
import type { PassContent } from '../pass-content.js';

/** Provider contract (plan §18.4). Adapters make HTTP calls only; the update service owns the database. */
export type WalletProviderId = 'apple' | 'google';
export type WalletPassRow = Selectable<WalletPassesTable>;

export interface TenantCtx {
  tenantId: string;
  /** Apple: push tokens of the devices registered for this pass (read by the update service). */
  devices?: { id: string; pushToken: string }[];
}

export type Availability = { ok: true } | { ok: false; reason: 'certificate_expired' | 'issuer_not_approved' | 'disabled' | 'not_configured' };

/** `removeDevices`: Apple device ids whose token APNs rejected (410, BadDeviceToken), §18.8. */
export type SyncResult = { removeDevices?: string[] } & (
  | { outcome: 'success'; httpStatus?: number }
  | { outcome: 'retry'; httpStatus?: number; retryAfterSec?: number; error: string; credentials?: boolean }
  | { outcome: 'permanent_failure'; httpStatus?: number; error: string; credentials?: boolean }
);

export type CreatedPass = { kind: 'pkpass'; bytes: Buffer } | { kind: 'save_url'; url: string };

export interface WalletProvider {
  readonly id: WalletProviderId;
  isAvailable(): Promise<Availability>;
  /** Google: insert or patch the tenant's LoyaltyClass. Apple: no-op. */
  ensureTenantResources(ctx: TenantCtx, c: PassContent): Promise<SyncResult & { externalId?: string }>;
  createPass(ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<CreatedPass>;
  /** Apple: APNs push to registered devices. Google: PATCH the object (absolute values). */
  syncPass(ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<SyncResult>;
  /** Apple: voided pass + push. Google: state INACTIVE. */
  invalidate(ctx: TenantCtx, pass: WalletPassRow, c: PassContent): Promise<SyncResult>;
  /** Apple: certificate expiry, for `wallet.cert_check` and the admin health screen. */
  certificateExpiresAt?(): Date | null;
}

/** Thrown by an adapter when the provider refuses to build (e.g. invalid content): never retried. */
export class PermanentWalletError extends Error {}

/** Labels printed on passes, in the pass language (§18.9 localization, §18.10). */
export const PASS_LABELS: Record<AppLocale, Record<'progress' | 'reward' | 'member' | 'memberCode' | 'available' | 'expiry' | 'address' | 'phone' | 'terms' | 'poweredBy' | 'description' | 'voided' | 'rewards', string>> = {
  fr: {
    progress: 'Progression',
    reward: 'Récompense',
    member: 'Membre',
    memberCode: 'Code membre',
    available: 'Récompenses disponibles',
    expiry: 'Prochaine expiration',
    address: 'Adresse',
    phone: 'Téléphone',
    terms: 'Conditions',
    poweredBy: 'Propulsé par {product}',
    description: 'Carte de fidélité — {business}',
    voided: 'Cette carte n’est plus active.',
    rewards: 'Récompenses',
  },
  ar: {
    progress: 'التقدّم',
    reward: 'المكافأة',
    member: 'العضو',
    memberCode: 'رمز العضو',
    available: 'مكافآت متاحة',
    expiry: 'أقرب انتهاء صلاحية',
    address: 'العنوان',
    phone: 'الهاتف',
    terms: 'الشروط',
    poweredBy: 'بدعم من {product}',
    description: 'بطاقة الولاء — {business}',
    voided: 'هذه البطاقة لم تعد نشطة.',
    rewards: 'المكافآت',
  },
  en: {
    progress: 'Progress',
    reward: 'Reward',
    member: 'Member',
    memberCode: 'Member code',
    available: 'Available rewards',
    expiry: 'Next expiry',
    address: 'Address',
    phone: 'Phone',
    terms: 'Terms',
    poweredBy: 'Powered by {product}',
    description: 'Loyalty card — {business}',
    voided: 'This card is no longer active.',
    rewards: 'Rewards',
  },
};

export const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '');

/** "7 / 10 washes" (Apple header) — the unit label is the tenant's own word, never a category string. */
export function progressText(c: PassContent): string | null {
  if (!c.progress) return null;
  const unit = c.progress.required === 1 ? c.progress.unitSingular : c.progress.unitPlural;
  return `${c.progress.earned} / ${c.progress.required} ${unit}`;
}

/** Expiry as a date in the pass language (no time; Africa/Tunis). */
export function expiryText(iso: string | null, locale: AppLocale): string | null {
  if (!iso) return null;
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-TN' : locale === 'en' ? 'en-GB' : 'fr-TN', { dateStyle: 'medium', timeZone: 'Africa/Tunis' }).format(new Date(iso));
}
