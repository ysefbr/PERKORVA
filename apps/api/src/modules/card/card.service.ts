import { sql } from 'kysely';
import { ok, rejected, type AppLocale, type Outcome } from '@lp/contracts';
import { CARD_LINK_FORMAT, candidateHashes, hashToken } from '../../core/crypto/tokens.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { uuidv7 } from '../../core/ids.js';
import { effectiveEntitlements, hasFeature } from '../../core/tenancy/index.js';
import { activeQrValue, type CustomerDeps } from '../customers/index.js';
import { readSettings } from '../tenants/index.js';
import { loyaltyFor } from '../loyalty/index.js';
import { rewardTextOf } from '../loyalty/progress.js';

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

/** GET /public/card: business, customer, program rules in plain words, progress, rewards. Wallets: P7. */
export async function getCard(deps: CustomerDeps, s: CardSubject, locale: AppLocale = 'fr') {
  return withTenantTx(deps.db, { tenantId: s.tenantId, userId: null, actorType: 'customer' }, async (tx, now) => {
    const row = await tx
      .selectFrom('customers as c')
      .innerJoin('tenants as t', 't.id', 'c.tenant_id')
      .innerJoin('business_categories as k', 'k.id', 't.category_id')
      .select(['c.first_name', 'c.member_code', 't.name', 't.branding', 't.settings', 't.phone_e164', 't.address', 't.status', 'k.icon_key'])
      .where('c.tenant_id', '=', s.tenantId)
      .where('c.id', '=', s.customerId)
      .executeTakeFirstOrThrow();
    const settings = readSettings(row.settings);
    const branded = hasFeature(await effectiveEntitlements(tx, s.tenantId, now), 'custom_branding');
    const ended = row.status === 'cancelled';
    const program = await tx
      .selectFrom('loyalty_programs as p')
      .leftJoin('loyalty_program_versions as v', (j) => j.onRef('v.tenant_id', '=', 'p.tenant_id').onRef('v.id', '=', 'p.current_version_id'))
      .select(['p.status', 'p.current_version_id', 'v.earning_model', 'v.required_points', 'v.unit_label_singular', 'v.unit_label_plural'])
      .where('p.tenant_id', '=', s.tenantId)
      .executeTakeFirst();
    const loyalty = (await loyaltyFor(tx, s.tenantId, [s.customerId], locale)).get(s.customerId)!;
    const recent = await tx
      .selectFrom('rewards')
      .select(['id', 'reward_type', 'name', 'discount_bp', 'amount_minor', 'currency', 'status', 'redeemed_at', 'expired_at', 'cancelled_at'])
      .where('tenant_id', '=', s.tenantId)
      .where('customer_id', '=', s.customerId)
      .where('status', 'in', ['redeemed', 'expired'])
      .orderBy('updated_at', 'desc')
      .limit(5)
      .execute();
    await tx.updateTable('customer_credentials').set({ last_used_at: now }).where('tenant_id', '=', s.tenantId).where('id', '=', s.credentialId).execute();
    return ok({
      business: {
        name: row.name,
        logoUrl: null,
        colors: branded ? row.branding : null,
        address: settings.cardDisplay.showAddress ? row.address : null,
        phone: settings.cardDisplay.showPhone ? row.phone_e164 : null,
      },
      customer: { firstName: row.first_name, memberCode: row.member_code },
      category: { iconKey: row.icon_key },
      program: ended
        ? { status: 'ended', earningModel: null, rules: null }
        : program && program.current_version_id
          ? {
              status: program.status === 'draft' ? 'not_configured' : program.status,
              earningModel: program.earning_model,
              rules: { requiredPoints: program.required_points, unitLabelSingular: program.unit_label_singular, unitLabelPlural: program.unit_label_plural, rewardText: loyalty.progress?.rewardText ?? null },
            }
          : { status: 'not_configured', earningModel: null, rules: null },
      // §14.3: a cancelled business's card says the program ended and hides the QR.
      qrValue: ended ? null : await activeQrValue(tx, deps, s.tenantId, s.customerId),
      progress: ended || !loyalty.progress ? null : { earnedPoints: loyalty.progress.earnedPoints, requiredPoints: loyalty.progress.requiredPoints, unitLabelSingular: loyalty.progress.unitLabelSingular, unitLabelPlural: loyalty.progress.unitLabelPlural },
      nextRewardText: ended ? null : (loyalty.progress?.rewardText ?? null),
      rewards: {
        available: loyalty.availableRewards.map((r) => ({ id: r.id, text: r.text, expiresAt: r.expiresAt })),
        recent: recent.map((r) => ({ id: r.id, text: rewardTextOf(r, locale, r.currency ?? 'TND'), status: r.status, at: r.redeemed_at ?? r.expired_at ?? r.cancelled_at })),
      },
      wallet: { apple: false, google: false }, // P7
      fetchedAt: now,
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
