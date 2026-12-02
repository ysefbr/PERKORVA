import { sql, type Kysely, type Transaction } from 'kysely';
import { ok, pickLocalized, rejected, TenantSettingsV2Schema, type AppLocale, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import type { Database } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { ProblemError } from '../../core/http/problem.js';
import { effectiveEntitlements, hasFeature, isOutcome, lockTenant, type TenantContext } from '../../core/tenancy/index.js';
import { readSettings, toTenantView, type TenantRow } from './tenant-view.js';
import type { UpdateTenantBody } from './tenants.schemas.js';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

const ctxOf = (t: TenantContext, userId: string) => ({ tenantId: t.tenantId, userId, actorType: 'user' as const });

/** Category capabilities overlaid with platform overrides (plan §3.6). Data-driven: no category codes here. */
async function capabilitiesOf(tx: Transaction<Database>, tenantId: string, base: readonly string[]): Promise<string[]> {
  const overrides = await tx.selectFrom('tenant_capability_overrides').select(['capability', 'enabled']).where('tenant_id', '=', tenantId).execute();
  const caps = new Set(base);
  for (const o of overrides) {
    if (o.enabled) caps.add(o.capability);
    else caps.delete(o.capability);
  }
  return [...caps].sort();
}

/** GET /t/{slug} (plan §19.4). */
export async function getTenant(db: Kysely<Database>, t: TenantContext, userId: string, locale: AppLocale) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    const tenant = await tx.selectFrom('tenants').selectAll().where('id', '=', t.tenantId).executeTakeFirstOrThrow();
    const category = await tx
      .selectFrom('business_categories')
      .select(['code', 'name', 'icon_key', 'capabilities', 'default_unit_label_singular', 'default_unit_label_plural'])
      .where('id', '=', tenant.category_id)
      .executeTakeFirstOrThrow();
    const entitlements = await effectiveEntitlements(tx, t.tenantId, now);
    const [branches, seats] = await Promise.all([
      tx.selectFrom('branches').select(sql<number>`count(*)::int`.as('n')).where('tenant_id', '=', t.tenantId).where('status', '=', 'active').executeTakeFirstOrThrow(),
      tx.selectFrom('tenant_memberships').select(sql<number>`count(*)::int`.as('n')).where('tenant_id', '=', t.tenantId).where('status', '=', 'active').executeTakeFirstOrThrow(),
    ]);
    return ok({
      tenant: toTenantView(tenant),
      category: {
        code: category.code,
        name: pickLocalized(category.name, locale),
        iconKey: category.icon_key,
        unitLabel: {
          singular: pickLocalized(category.default_unit_label_singular, locale),
          plural: pickLocalized(category.default_unit_label_plural, locale),
        },
      },
      capabilities: await capabilitiesOf(tx, t.tenantId, category.capabilities),
      entitlements,
      usage: { branches: branches.n, seats: seats.n },
      settings: readSettings(tenant.settings),
      membership: { id: t.membershipId, role: t.role, permissions: [...t.permissions].sort(), branchIds: t.branchIds },
    });
  });
}

const COLOR_KEYS = new Set(['primaryColor', 'foregroundColor', 'labelColor']);

const COLUMN: Record<Exclude<keyof UpdateTenantBody, 'settings' | 'branding'>, keyof TenantRow> = {
  name: 'name',
  legalName: 'legal_name',
  taxIdentifier: 'tax_identifier',
  contactEmail: 'contact_email',
  phone: 'phone_e164',
  websiteUrl: 'website_url',
  address: 'address',
  timezone: 'timezone',
  locale: 'locale',
};

/**
 * PATCH /t/{slug} (plan §19.4). Branding colours need the `custom_branding` entitlement; clearing them
 * is always allowed. Settings groups are merged into the stored V2 document and re-validated whole.
 */
export async function updateTenant(
  db: Kysely<Database>,
  t: TenantContext,
  userId: string,
  body: UpdateTenantBody,
  meta: RequestMeta,
): Promise<Outcome<{ tenant: ReturnType<typeof toTenantView> }>> {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    const locked = await lockTenant(tx, t.tenantId, 'configure', 'update');
    if (isOutcome(locked)) return locked;

    if (body.branding) {
      const entitlements = await effectiveEntitlements(tx, t.tenantId, now);
      if (!hasFeature(entitlements, 'custom_branding')) return rejected(402, 'FEATURE_NOT_IN_PLAN', { feature: 'custom_branding' });
    }

    const current = await tx.selectFrom('tenants').selectAll().where('id', '=', t.tenantId).executeTakeFirstOrThrow();
    const set: Record<string, unknown> = {};
    for (const [key, column] of Object.entries(COLUMN) as [keyof typeof COLUMN, keyof TenantRow][]) {
      if (body[key] !== undefined) set[column] = body[key];
    }
    if (body.branding !== undefined) {
      // The colour set is replaced as a whole; other branding keys (logo, later) are kept.
      const rest = Object.fromEntries(Object.entries(current.branding).filter(([k]) => !COLOR_KEYS.has(k)));
      set.branding = body.branding === null ? rest : { ...rest, ...body.branding };
    }
    if (body.settings !== undefined) {
      const groups = Object.fromEntries(Object.entries(body.settings).filter(([, v]) => v !== undefined));
      const next = TenantSettingsV2Schema.parse({ ...readSettings(current.settings), ...groups, schemaVersion: 2 });
      // Services arrive in P4; until then no id can belong to this tenant.
      if (next.visitForm.defaultServiceIds.length > 0) {
        throw new ProblemError('VALIDATION_FAILED', undefined, {}, [
          { path: 'settings.visitForm.defaultServiceIds', code: 'unknown_service', message: 'service not found' },
        ]);
      }
      set.settings = next;
    }

    const updated = await tx.updateTable('tenants').set(set).where('id', '=', t.tenantId).returningAll().executeTakeFirstOrThrow();
    await recordAudit(tx, {
      tenantId: t.tenantId,
      actorType: 'user',
      actorUserId: userId,
      actorMembershipId: t.membershipId,
      action: 'tenant.updated',
      targetType: 'tenant',
      targetId: t.tenantId,
      metadata: { fields: Object.keys(body).sort() },
      ...meta,
    });
    // P7: enqueue wallet.tenant_changed when displayed fields change.
    return ok({ tenant: toTenantView(updated) });
  });
}
