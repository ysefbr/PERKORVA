import type { Transaction } from 'kysely';
import type { AppLocale } from '@lp/contracts';
import { canonicalHash } from '../../core/crypto/canonical.js';
import { deriveQrToken, type TokenKeys } from '../../core/crypto/tokens.js';
import type { Database } from '../../core/db/schema.js';
import { effectiveEntitlements, hasFeature } from '../../core/tenancy/index.js';
import { loyaltyFor } from '../loyalty/index.js';
import { readSettings } from '../tenants/index.js';

type Tx = Transaction<Database>;

/**
 * Provider-neutral pass content (plan §18.3). Built from database state only; the loyalty engine
 * knows nothing about it. Wording comes from the shared reward formatter, never from category code.
 * `qrValue` is derived from the active QR credential (§12.1) and never stored.
 */
export interface PassContent {
  schemaVersion: 2;
  tenant: {
    id: string;
    name: string;
    categoryIconKey: string;
    logoUrl: string | null;
    colors: { bg: string; fg: string; label: string } | null;
    address: string | null;
    phone: string | null;
    locations: { lat: number; lng: number }[];
  };
  customer: { firstName: string; memberCode: string; memberSince: string };
  program: { status: 'active' | 'paused' | 'ended'; earningModel: 'per_visit' | 'per_service' | 'per_amount' | null };
  progress: { earned: number; required: number; unitSingular: string; unitPlural: string; display: 'dots' | 'bar' } | null;
  reward: { nextRewardText: string | null; availableCount: number; nextExpiry: string | null };
  qrValue: string | null;
  state: 'active' | 'voided';
  locale: AppLocale;
}

/** The tenant half, shared by every pass of a business (batched rebuilds, §18.8). */
export interface TenantPart {
  tenant: PassContent['tenant'];
  program: PassContent['program'];
  locale: AppLocale;
}

const MAX_LOCATIONS = 10; // Apple's limit for relevant locations

/** One line, in a fixed order, from the structured tenant address (§9 `tenants.address`). */
export function addressLine(a: unknown): string | null {
  if (!a || typeof a !== 'object') return null;
  const x = a as { line1?: string; line2?: string; city?: string; postalCode?: string; governorate?: string };
  const parts = [x.line1, x.line2, [x.postalCode, x.city].filter(Boolean).join(' '), x.governorate].filter((p): p is string => !!p && p.trim() !== '');
  return parts.length ? parts.join(', ') : null;
}

export async function buildTenantPart(tx: Tx, tenantId: string, now: Date): Promise<TenantPart> {
  const t = await tx
    .selectFrom('tenants as t')
    .innerJoin('business_categories as k', 'k.id', 't.category_id')
    .select(['t.id', 't.name', 't.status', 't.branding', 't.settings', 't.phone_e164', 't.address', 't.locale', 'k.icon_key'])
    .where('t.id', '=', tenantId)
    .executeTakeFirstOrThrow();
  const [program, branches, entitlements] = await Promise.all([
    tx
      .selectFrom('loyalty_programs as p')
      .leftJoin('loyalty_program_versions as v', (j) => j.onRef('v.tenant_id', '=', 'p.tenant_id').onRef('v.id', '=', 'p.current_version_id'))
      .select(['p.status', 'v.earning_model'])
      .where('p.tenant_id', '=', tenantId)
      .executeTakeFirst(),
    tx
      .selectFrom('branches')
      .select(['latitude', 'longitude'])
      .where('tenant_id', '=', tenantId)
      .where('status', '=', 'active')
      .where('latitude', 'is not', null)
      .where('longitude', 'is not', null)
      .orderBy('created_at')
      .orderBy('id')
      .limit(MAX_LOCATIONS)
      .execute(),
    effectiveEntitlements(tx, tenantId, now),
  ]);
  const display = readSettings(t.settings).cardDisplay; // same rules as the card page (C-05)
  const b = (t.branding ?? {}) as { primaryColor?: string; foregroundColor?: string; labelColor?: string };
  const branded = hasFeature(entitlements, 'custom_branding') && !!b.primaryColor && !!b.foregroundColor;
  const ended = t.status === 'cancelled' || t.status === 'archived';
  return {
    tenant: {
      id: t.id,
      name: t.name,
      categoryIconKey: t.icon_key,
      logoUrl: null, // tenant logo uploads are not in the MVP yet; adapters use the platform logo
      colors: branded ? { bg: b.primaryColor!, fg: b.foregroundColor!, label: b.labelColor ?? b.foregroundColor! } : null,
      address: display.showAddress ? addressLine(t.address) : null,
      phone: display.showPhone ? t.phone_e164 : null,
      locations: display.showAddress ? branches.map((r) => ({ lat: Number(r.latitude), lng: Number(r.longitude) })) : [],
    },
    program: {
      status: ended ? 'ended' : program?.status === 'active' && program.earning_model ? 'active' : 'paused',
      earningModel: (program?.earning_model as PassContent['program']['earningModel']) ?? null,
    },
    locale: t.locale,
  };
}

/**
 * Content for several customers of one tenant. A customer who is not active, or whose pass is
 * revoked (`voided`), gets the voided form: business identity and member code only, no QR.
 */
export async function buildCustomerContents(
  tx: Tx,
  keys: TokenKeys,
  part: TenantPart,
  customerIds: string[],
  voided: ReadonlySet<string> = new Set(),
): Promise<Map<string, PassContent>> {
  const out = new Map<string, PassContent>();
  if (!customerIds.length) return out;
  const tenantId = part.tenant.id;
  const customers = await tx
    .selectFrom('customers')
    .select(['id', 'first_name', 'member_code', 'status', 'preferred_locale', 'created_at'])
    .where('tenant_id', '=', tenantId)
    .where('id', 'in', customerIds)
    .execute();
  const qr = await tx
    .selectFrom('customer_credentials')
    .select(['id', 'customer_id', 'derivation_key_version'])
    .where('tenant_id', '=', tenantId)
    .where('customer_id', 'in', customerIds)
    .where('kind', '=', 'qr')
    .where('status', '=', 'active')
    .execute();
  const qrOf = new Map(qr.map((q) => [q.customer_id, q]));
  // Progress and rewards in each customer's language; group by locale to keep it to a few queries.
  const byLocale = new Map<AppLocale, string[]>();
  for (const c of customers) {
    const l = c.preferred_locale ?? part.locale;
    byLocale.set(l, [...(byLocale.get(l) ?? []), c.id]);
  }
  const loyalty = new Map<string, Awaited<ReturnType<typeof loyaltyFor>> extends Map<string, infer V> ? V : never>();
  for (const [l, ids] of byLocale) for (const [id, v] of await loyaltyFor(tx, tenantId, ids, l)) loyalty.set(id, v);

  for (const c of customers) {
    const locale = c.preferred_locale ?? part.locale;
    const isVoided = voided.has(c.id) || c.status !== 'active';
    const base = {
      schemaVersion: 2 as const,
      tenant: part.tenant,
      customer: { firstName: c.first_name, memberCode: c.member_code, memberSince: c.created_at.toISOString().slice(0, 10) },
      locale,
    };
    if (isVoided) {
      out.set(c.id, {
        ...base,
        program: part.program,
        progress: null,
        reward: { nextRewardText: null, availableCount: 0, nextExpiry: null },
        qrValue: null,
        state: 'voided',
      });
      continue;
    }
    const l = loyalty.get(c.id);
    const ended = part.program.status === 'ended';
    const p = !ended ? l?.progress : null;
    const available = ended ? [] : (l?.availableRewards ?? []);
    const expiries = available.map((r) => r.expiresAt).filter((d): d is Date => d !== null).sort((a, b) => a.getTime() - b.getTime());
    const cred = qrOf.get(c.id);
    out.set(c.id, {
      ...base,
      program: part.program,
      progress: p
        ? { earned: p.earnedPoints, required: p.requiredPoints, unitSingular: p.unitLabelSingular, unitPlural: p.unitLabelPlural, display: p.requiredPoints <= 20 ? 'dots' : 'bar' }
        : null,
      reward: { nextRewardText: available[0]?.text ?? p?.rewardText ?? null, availableCount: available.length, nextExpiry: expiries[0]?.toISOString() ?? null },
      // §14.3: an ended program hides the QR, as on the card.
      qrValue: !ended && cred ? deriveQrToken(keys, cred.id, cred.derivation_key_version ?? keys.qrVersion) : null,
      state: 'active',
    });
  }
  return out;
}

export async function buildPassContent(tx: Tx, keys: TokenKeys, tenantId: string, customerId: string, now: Date, voided = false): Promise<PassContent> {
  const part = await buildTenantPart(tx, tenantId, now);
  const c = (await buildCustomerContents(tx, keys, part, [customerId], voided ? new Set([customerId]) : undefined)).get(customerId);
  if (!c) throw new Error('customer not found for pass content');
  return c;
}

/** `sha256(canonicalJson(content))` (§18.3): QR rotation, progress, labels, reward and branding all change it. */
export const contentHash = (c: PassContent): Buffer => canonicalHash(c);
