import { sql } from 'kysely';
import { ok, pickLocalized, rejected, type AppLocale, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import { uniqueViolation } from '../../core/db/pg-errors.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { checkLimit, effectiveEntitlements, hasFeature, isOutcome, lockTenant } from '../../core/tenancy/index.js';
import { cardLinkUrl, countActiveCustomers, insertCustomer, phoneOwner, type CustomerDeps } from '../customers/index.js';
import { logoUrlFor, readSettings } from '../tenants/index.js';
import { consentChannels } from './card.service.js';

/**
 * Public self sign-up (plan §13.1, §19.9, C-08). Open only when the business enabled it and can
 * operate; every other case answers the same 404, so slugs cannot be probed. An existing phone and
 * a full plan both answer the same neutral 202 (no enumeration); the owner sees an audit alert.
 */
const NEUTRAL = { message: 'request_received' } as const;

async function resolvePublic(deps: CustomerDeps, slug: string): Promise<{ tenantId: string } | null> {
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) return null;
  const { rows } = await sql<{ tenant_id: string; tenant_status: string }>`select * from resolve_public_tenant(${slug})`.execute(deps.db);
  return rows[0] ? { tenantId: rows[0].tenant_id } : null;
}

const OPEN = new Set(['trial', 'active', 'past_due']);
const notFound = () => rejected(404, 'TENANT_NOT_FOUND');

/** GET /public/join/{slug}: the business header for the sign-up page. */
export async function joinInfo(deps: CustomerDeps, slug: string, locale: AppLocale) {
  const r = await resolvePublic(deps, slug);
  if (!r) return notFound();
  return withTenantTx(deps.db, { tenantId: r.tenantId, userId: null, actorType: 'customer' }, async (tx, now) => {
    const t = await tx
      .selectFrom('tenants as t')
      .innerJoin('business_categories as k', 'k.id', 't.category_id')
      .select(['t.name', 't.status', 't.settings', 't.branding', 't.country_code', 'k.icon_key', 'k.name as category_name'])
      .where('t.id', '=', r.tenantId)
      .executeTakeFirstOrThrow();
    if (!OPEN.has(t.status) || !readSettings(t.settings).selfSignupEnabled) return notFound();
    const branded = hasFeature(await effectiveEntitlements(tx, r.tenantId, now), 'custom_branding');
    return ok({
      business: { name: t.name, logoUrl: branded ? logoUrlFor(t.branding, r.tenantId) : null, colors: branded ? t.branding : null, categoryName: pickLocalized(t.category_name, locale), iconKey: t.icon_key },
      country: t.country_code,
      consentChannels: consentChannels(readSettings(t.settings)),
    });
  });
}

export interface JoinBody {
  firstName: string;
  phone: string;
  consent: { granted: boolean; channels: string[] };
  turnstileToken: string;
  locale: AppLocale;
}

/** POST /public/join/{slug}: Turnstile first (outside any transaction), then L1 → L1c → insert. */
export async function join(deps: CustomerDeps, slug: string, body: JoinBody, ip: string | null): Promise<Outcome<unknown>> {
  if (!(await deps.captcha.verify(body.turnstileToken, ip))) {
    return rejected(400, 'VALIDATION_FAILED', { errors: [{ path: 'turnstileToken', code: 'captcha_failed', message: 'verification failed' }] });
  }
  const r = await resolvePublic(deps, slug);
  if (!r) return notFound();
  try {
    return await joinTx(deps, r.tenantId, body, ip);
  } catch (err) {
    // A concurrent sign-up with the same phone lost the unique-index race: same neutral answer.
    if (uniqueViolation(err) === 'customers_phone_uq') return ok(NEUTRAL, 202);
    throw err;
  }
}

function joinTx(deps: CustomerDeps, tenantId: string, body: JoinBody, ip: string | null) {
  const r = { tenantId };
  return withTenantTx(deps.db, { tenantId, userId: null, actorType: 'customer' }, async (tx, now): Promise<Outcome<unknown>> => {
    const locked = await lockTenant(tx, r.tenantId, 'operate');
    if (isOutcome(locked)) return notFound();
    const tenant = await tx.selectFrom('tenants').select('settings').where('id', '=', r.tenantId).executeTakeFirstOrThrow();
    if (!readSettings(tenant.settings).selfSignupEnabled) return notFound();
    const audit = { tenantId: r.tenantId, actorType: 'customer' as const, ip, userAgent: null };
    const limited = await checkLimit(tx, r.tenantId, 'customers_limit', await effectiveEntitlements(tx, r.tenantId, now), countActiveCustomers(tx, r.tenantId));
    if (limited) {
      await recordAudit(tx, { ...audit, action: 'customer.self_signup_blocked', metadata: { reason: 'customers_limit', ...(limited.kind === 'rejected' ? limited.detail : {}) } });
      return ok(NEUTRAL, 202);
    }
    if (await phoneOwner(tx, r.tenantId, body.phone)) {
      await recordAudit(tx, { ...audit, action: 'customer.self_signup_duplicate', metadata: { reason: 'phone_exists' } });
      return ok(NEUTRAL, 202);
    }
    const { row, cardLinkToken } = await insertCustomer(tx, deps, r.tenantId, now, {
      firstName: body.firstName,
      lastName: null,
      phone: body.phone,
      email: null,
      preferredLocale: body.locale,
      homeBranchId: null,
      consent: body.consent,
      source: 'self_signup',
      membershipId: null,
      ip,
    });
    await recordAudit(tx, { ...audit, action: 'customer.created', targetType: 'customer', targetId: row.id, metadata: { source: 'self_signup' } });
    return ok({ cardLinkUrl: cardLinkUrl(deps, cardLinkToken) }, 201);
  });
}
