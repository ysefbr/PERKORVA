import { sql } from 'kysely';
import { ok, pickLocalized, rejected, type AppLocale, type Outcome } from '@lp/contracts';
import { CARD_LINK_FORMAT, candidateHashes, hashToken } from '../../core/crypto/tokens.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { uuidv7 } from '../../core/ids.js';
import { effectiveEntitlements, hasFeature } from '../../core/tenancy/index.js';
import { activeQrValue, LAST_USED_GRANULARITY_MS, type CustomerDeps } from '../customers/index.js';
import { logoUrlFor, readSettings } from '../tenants/index.js';
import { loyaltyFor } from '../loyalty/index.js';
import { rewardTextOf } from '../loyalty/progress.js';
import { walletButtons, type WalletDeps } from '../wallet/index.js';

/**
 * Public customer card (plan §19.9, §23). The card-link token is the only credential; it is resolved
 * through the SECURITY DEFINER `resolve_card_link`, then everything runs under the tenant's RLS
 * context as actor `customer`. The card never shows the phone of the customer, last name, staff or prices.
 */
interface Resolved {
  tenant_id: string;
  customer_id: string;
  credential_id: string;
  credential_status: 'active' | 'revoked';
  revoked_reason: string | null;
  customer_status: string;
  tenant_status: string;
}

export interface CardSubject {
  tenantId: string;
  customerId: string;
  credentialId: string;
  tenantStatus: string;
}

/** Bearer → subject, or the §19.9 error for the token's state. Format is checked before any lookup. */
export async function authenticateCard(deps: CustomerDeps, header: string | undefined): Promise<CardSubject | Outcome<never>> {
  const match = /^Card (\S+)$/.exec(header ?? '');
  if (!match) return rejected(401, 'UNAUTHENTICATED');
  const token = match[1]!;
  if (!CARD_LINK_FORMAT.test(token)) return rejected(422, 'CARD_TOKEN_MALFORMED');

  for (const { version, hash } of candidateHashes(deps.tokens, 'card_link', token)) {
    const { rows } = await sql<Resolved>`select * from resolve_card_link(${hash})`.execute(deps.db);
    const r = rows[0];
    if (!r) continue;
    if (r.tenant_status === 'archived') return rejected(410, 'PROGRAM_ENDED');
    if (r.credential_status === 'revoked') {
      return r.revoked_reason === 'rotated' || r.revoked_reason === 'key_rotation' ? rejected(410, 'CARD_LINK_REPLACED') : rejected(410, 'CARD_INACTIVE');
    }
    if (r.customer_status !== 'active') return rejected(410, 'CARD_INACTIVE');
    if (version !== deps.tokens.pepperVersion) {
      // §12.4 lazy migration: re-hash with the current pepper in the same request.
      await withTenantTx(deps.db, { tenantId: r.tenant_id, userId: null, actorType: 'customer' }, (tx) =>
        tx
          .updateTable('customer_credentials')
          .set({ token_hash: hashToken(deps.tokens, 'card_link', token), hash_key_version: deps.tokens.pepperVersion })
          .where('tenant_id', '=', r.tenant_id)
          .where('id', '=', r.credential_id)
          .execute(),
      );
    }
    return { tenantId: r.tenant_id, customerId: r.customer_id, credentialId: r.credential_id, tenantStatus: r.tenant_status };
  }
  return rejected(404, 'CARD_NOT_FOUND');
}

const ALL_CHANNELS = ['sms', 'whatsapp', 'email'] as const;

/** Channels the business uses for customer messages; all three while none is configured yet. */
export function consentChannels(settings: ReturnType<typeof readSettings>): string[] {
  const n = settings.notifications;
  const used = ALL_CHANNELS.filter((c) => n.rewardUnlocked[c] || n.rewardExpiring[c]);
  return used.length ? [...used] : [...ALL_CHANNELS];
}

/**
 * GET /public/card (§19.9, C-01): business identity, the customer's first name and member code, the
 * program rules in plain-words form, progress, rewards and consent. Never the phone, last name,
 * staff or prices. Wallet buttons follow the platform flags, the plan and provider health (§18.1).
 */
export async function getCard(deps: CustomerDeps, s: CardSubject, locale: AppLocale = 'fr', wallet?: WalletDeps) {
  return withTenantTx(deps.db, { tenantId: s.tenantId, userId: null, actorType: 'customer' }, async (tx, now) => {
    const row = await tx
      .selectFrom('customers as c')
      .innerJoin('tenants as t', 't.id', 'c.tenant_id')
      .innerJoin('business_categories as k', 'k.id', 't.category_id')
      .select(['c.first_name', 'c.member_code', 'c.marketing_consent_at', 'c.marketing_channels', 't.name', 't.branding', 't.settings', 't.phone_e164', 't.address', 't.status', 't.currency', 'k.icon_key', 'k.name as category_name'])
      .where('c.tenant_id', '=', s.tenantId)
      .where('c.id', '=', s.customerId)
      .executeTakeFirstOrThrow();
    const settings = readSettings(row.settings);
    const branded = hasFeature(await effectiveEntitlements(tx, s.tenantId, now), 'custom_branding');
    const ended = row.status === 'cancelled';
    const [program, branches, recent] = await Promise.all([
      tx
        .selectFrom('loyalty_programs as p')
        .leftJoin('loyalty_program_versions as v', (j) => j.onRef('v.tenant_id', '=', 'p.tenant_id').onRef('v.id', '=', 'p.current_version_id'))
        .select([
          'p.status',
          'p.current_version_id',
          'v.earning_model',
          'v.required_points',
          'v.unit_label_singular',
          'v.unit_label_plural',
          'v.points_per_visit',
          'v.amount_unit_minor',
          'v.points_per_amount_unit',
          'v.reward_validity_days',
          'v.reward_type',
          'v.reward_name',
          'v.reward_discount_bp',
          'v.reward_amount_minor',
        ])
        .where('p.tenant_id', '=', s.tenantId)
        .executeTakeFirst(),
      tx.selectFrom('branches').select(['name', 'address', 'latitude', 'longitude', 'opening_hours']).where('tenant_id', '=', s.tenantId).where('status', '=', 'active').orderBy('created_at').execute(),
      tx
        .selectFrom('rewards')
        .select(['id', 'reward_type', 'name', 'discount_bp', 'amount_minor', 'currency', 'status', 'redeemed_at', 'expired_at', 'cancelled_at'])
        .where('tenant_id', '=', s.tenantId)
        .where('customer_id', '=', s.customerId)
        .where('status', 'in', ['redeemed', 'expired'])
        .orderBy('updated_at', 'desc')
        .limit(5)
        .execute(),
    ]);
    const loyalty = (await loyaltyFor(tx, s.tenantId, [s.customerId], locale)).get(s.customerId)!;
    // "Last used" has hour granularity: a card opened again within the hour writes nothing (P13).
    await tx
      .updateTable('customer_credentials')
      .set({ last_used_at: now })
      .where('tenant_id', '=', s.tenantId)
      .where('id', '=', s.credentialId)
      .where((w) => w.or([w('last_used_at', 'is', null), w('last_used_at', '<', new Date(now.getTime() - LAST_USED_GRANULARITY_MS))]))
      .execute();
    const v = program?.current_version_id && program.reward_type ? program : null;
    const show = settings.cardDisplay;
    return ok({
      business: {
        name: row.name,
        logoUrl: branded ? logoUrlFor(row.branding, s.tenantId) : null,
        colors: branded ? row.branding : null,
        categoryName: pickLocalized(row.category_name, locale),
        address: show.showAddress ? row.address : null,
        phone: show.showPhone ? row.phone_e164 : null,
        locations: branches.map((b) => ({
          name: b.name,
          address: show.showAddress ? b.address : null,
          latitude: show.showAddress && b.latitude !== null ? Number(b.latitude) : null,
          longitude: show.showAddress && b.longitude !== null ? Number(b.longitude) : null,
          openingHours: show.showOpeningHours ? b.opening_hours : null,
        })),
      },
      customer: { firstName: row.first_name, memberCode: row.member_code },
      category: { iconKey: row.icon_key },
      program: ended
        ? { status: 'ended', earningModel: null, rules: null }
        : v
          ? {
              status: v.status === 'draft' ? 'not_configured' : v.status,
              earningModel: v.earning_model,
              rules: {
                requiredPoints: v.required_points,
                unitLabelSingular: v.unit_label_singular,
                unitLabelPlural: v.unit_label_plural,
                rewardText: rewardTextOf(v as Parameters<typeof rewardTextOf>[0], locale, row.currency),
                pointsPerVisit: v.points_per_visit,
                amountUnitMinor: v.amount_unit_minor === null ? null : Number(v.amount_unit_minor),
                pointsPerAmountUnit: v.points_per_amount_unit,
                rewardValidityDays: v.reward_validity_days,
                currency: row.currency,
              },
            }
          : { status: 'not_configured', earningModel: null, rules: null },
      // §14.3: a cancelled business's card says the program ended and hides the QR.
      qrValue: ended ? null : await activeQrValue(tx, deps, s.tenantId, s.customerId),
      progress:
        ended || !loyalty.progress
          ? null
          : {
              earnedPoints: loyalty.progress.earnedPoints,
              requiredPoints: loyalty.progress.requiredPoints,
              remaining: loyalty.progress.requiredPoints - loyalty.progress.earnedPoints,
              unitLabelSingular: loyalty.progress.unitLabelSingular,
              unitLabelPlural: loyalty.progress.unitLabelPlural,
            },
      nextRewardText: ended ? null : (loyalty.progress?.rewardText ?? null),
      rewards: {
        available: loyalty.availableRewards.map((r) => ({ id: r.id, type: r.type, text: r.text, expiresAt: r.expiresAt })),
        recent: recent.map((r) => ({ id: r.id, text: rewardTextOf(r, locale, r.currency ?? row.currency), status: r.status, at: r.redeemed_at ?? r.expired_at ?? r.cancelled_at })),
      },
      consent: { granted: row.marketing_consent_at !== null, channels: row.marketing_channels, at: row.marketing_consent_at, availableChannels: consentChannels(settings) },
      wallet: ended ? { apple: false, google: false } : await walletButtons(wallet, tx, s.tenantId, now),
      fetchedAt: now,
    });
  });
}

const PAGE = 20;
const encodeCursor = (at: Date, id: string) => Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');
function decodeCursor(c: string | undefined): { at: Date; id: string } | null {
  if (!c) return null;
  const [at, id] = Buffer.from(c, 'base64url').toString().split('|');
  const d = at ? new Date(at) : null;
  return d && !Number.isNaN(d.getTime()) && id && /^[0-9a-f-]{36}$/i.test(id) ? { at: d, id } : null;
}

/**
 * GET /public/card/visits (C-04): confirmed visits (date, location, services, points, and the amount
 * for spend-based visits) and owner adjustments, newest first. Voided visits are hidden; staff names
 * never appear.
 */
export async function cardVisits(deps: CustomerDeps, s: CardSubject, cursor: string | undefined) {
  return withTenantTx(deps.db, { tenantId: s.tenantId, userId: null, actorType: 'customer' }, async (tx) => {
    const before = decodeCursor(cursor);
    let vq = tx
      .selectFrom('visits as v')
      .innerJoin('branches as b', (j) => j.onRef('b.tenant_id', '=', 'v.tenant_id').onRef('b.id', '=', 'v.branch_id'))
      .leftJoin('loyalty_program_versions as pv', (j) => j.onRef('pv.tenant_id', '=', 'v.tenant_id').onRef('pv.id', '=', 'v.program_version_id'))
      .select(['v.id', 'v.occurred_at as at', 'v.points', 'v.eligible_amount_minor', 'v.currency', 'b.name as branch', 'pv.earning_model'])
      .where('v.tenant_id', '=', s.tenantId)
      .where('v.customer_id', '=', s.customerId)
      .where('v.status', '=', 'confirmed');
    if (before) vq = vq.where(sql<boolean>`(v.occurred_at, v.id) < (${before.at}, ${before.id}::uuid)`);
    let aq = tx
      .selectFrom('loyalty_ledger_entries')
      .select(['adjustment_group_id as id', sql<Date>`min(effective_at)`.as('at'), sql<number>`sum(points)::int`.as('points')])
      .where('tenant_id', '=', s.tenantId)
      .where('customer_id', '=', s.customerId)
      .where('entry_type', '=', 'manual_adjustment')
      .groupBy('adjustment_group_id');
    if (before) aq = aq.having(sql<boolean>`(min(effective_at), adjustment_group_id) < (${before.at}, ${before.id}::uuid)`);
    const [visits, adjustments] = await Promise.all([
      vq.orderBy('v.occurred_at', 'desc').orderBy('v.id', 'desc').limit(PAGE + 1).execute(),
      aq.orderBy(sql`min(effective_at)`, 'desc').orderBy('adjustment_group_id', 'desc').limit(PAGE + 1).execute(),
    ]);
    const lines = visits.length
      ? await tx
          .selectFrom('visit_services as l')
          .innerJoin('services as sv', (j) => j.onRef('sv.tenant_id', '=', 'l.tenant_id').onRef('sv.id', '=', 'l.service_id'))
          .select(['l.visit_id', 'sv.name', 'l.quantity'])
          .where('l.tenant_id', '=', s.tenantId)
          .where('l.visit_id', 'in', visits.map((v) => v.id))
          .execute()
      : [];
    type Item = { id: string; at: Date; kind: 'visit' | 'adjustment'; branchName: string | null; services: string[]; points: number; amountMinor: number | null; currency: string | null };
    const items: Item[] = [
      ...visits.map((v) => ({
        id: v.id,
        at: v.at,
        kind: 'visit' as const,
        branchName: v.branch,
        services: lines.filter((l) => l.visit_id === v.id).map((l) => (l.quantity > 1 ? `${l.name} × ${l.quantity}` : l.name)),
        points: v.points,
        amountMinor: v.earning_model === 'per_amount' && v.eligible_amount_minor !== null ? Number(v.eligible_amount_minor) : null,
        currency: v.currency,
      })),
      ...adjustments.map((a) => ({ id: a.id!, at: new Date(a.at), kind: 'adjustment' as const, branchName: null, services: [], points: a.points, amountMinor: null, currency: null })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : -1));
    const page = items.slice(0, PAGE);
    const last = page.at(-1);
    return ok({ items: page.map(({ id: _id, ...rest }) => ({ ...rest, date: rest.at })), nextCursor: items.length > PAGE && last ? encodeCursor(last.at, last.id) : null });
  });
}

/** GET /public/card/rewards (C-03): every reward except those replaced by a recalculation. */
export async function cardRewards(deps: CustomerDeps, s: CardSubject, cursor: string | undefined, locale: AppLocale) {
  return withTenantTx(deps.db, { tenantId: s.tenantId, userId: null, actorType: 'customer' }, async (tx) => {
    const before = decodeCursor(cursor);
    const tenant = await tx.selectFrom('tenants').select('currency').where('id', '=', s.tenantId).executeTakeFirstOrThrow();
    let q = tx
      .selectFrom('rewards')
      .select(['id', 'reward_type', 'name', 'discount_bp', 'amount_minor', 'currency', 'status', 'issued_at', 'expires_at', 'redeemed_at', 'expired_at', 'cancelled_at'])
      .where('tenant_id', '=', s.tenantId)
      .where('customer_id', '=', s.customerId)
      .where((eb) => eb.or([eb('cancel_kind', 'is', null), eb('cancel_kind', '<>', 'recalculation')]));
    if (before) q = q.where(sql<boolean>`(issued_at, id) < (${before.at}, ${before.id}::uuid)`);
    const rows = await q.orderBy('issued_at', 'desc').orderBy('id', 'desc').limit(PAGE + 1).execute();
    const page = rows.slice(0, PAGE);
    const last = page.at(-1);
    return ok({
      items: page.map((r) => ({
        id: r.id,
        text: rewardTextOf(r, locale, r.currency ?? tenant.currency),
        status: r.status,
        issuedAt: r.issued_at,
        expiresAt: r.expires_at,
        redeemedAt: r.redeemed_at,
        expiredAt: r.expired_at,
        cancelledAt: r.cancelled_at,
      })),
      nextCursor: rows.length > PAGE && last ? encodeCursor(last.issued_at, last.id) : null,
    });
  });
}

/** PUT /public/card/consent: the customer changes their own marketing consent (event `card`). */
export async function setConsent(deps: CustomerDeps, s: CardSubject, granted: boolean, channels: string[], ip: string | null) {
  return withTenantTx(deps.db, { tenantId: s.tenantId, userId: null, actorType: 'customer' }, async (tx, now): Promise<Outcome<null>> => {
    const c = await tx.selectFrom('customers').select(['marketing_consent_at']).where('tenant_id', '=', s.tenantId).where('id', '=', s.customerId).forNoKeyUpdate().executeTakeFirstOrThrow();
    await tx
      .updateTable('customers')
      .set({ marketing_consent_at: granted ? (c.marketing_consent_at ?? now) : null, marketing_channels: granted ? channels : [] })
      .where('tenant_id', '=', s.tenantId)
      .where('id', '=', s.customerId)
      .execute();
    await tx
      .insertInto('customer_consent_events')
      .values({ id: uuidv7(), tenant_id: s.tenantId, customer_id: s.customerId, granted, channels: granted ? channels : [], source: 'card', ip })
      .execute();
    return ok(null, 204);
  });
}
