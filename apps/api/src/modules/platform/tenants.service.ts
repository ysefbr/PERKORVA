import { ok, pickLocalized, rejected, type AppLocale, type Outcome, type PlatformRoleName, type TenantStatus } from '@lp/contracts';
import type { Localized } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { effectiveCapabilities } from '../../core/tenancy/capabilities.js';
import { effectiveEntitlements, limitOf } from '../../core/tenancy/entitlements.js';
import { applyChange, previewIn, type ConfirmInput } from '../category-change/category-change.service.js';
import { maskPhone } from '../customers/customers.service.js';
import { currentUsage, LIMIT_KEYS } from '../billing/usage.js';
import { transitionTenant } from '../tenants/tenant-status.js';
import { cursorFilter, cursorOf, likePattern, pctx, platformAudit, type Actor, type PlatformDeps } from './common.js';
import { tenantRates } from './monitor.service.js';
import { tenantWallet } from './wallet-health.service.js';

/** A-03 tenants list, A-04 tenant detail and its actions (plan §19.11, §24). */

export const CAPABILITIES = ['service_attributes', 'appointments', 'vehicles', 'prepaid_packages', 'product_sales'] as const;

export interface TenantsQuery {
  q?: string | undefined;
  status?: string | undefined;
  planCode?: string | undefined;
  categoryCode?: string | undefined;
  earningModel?: string | undefined;
  trialEndingWithinDays?: number | undefined;
  limit: number;
  cursor?: string | undefined;
}

export async function listTenants(deps: PlatformDeps, q: TenantsQuery, locale: AppLocale, now: Date) {
  let query = deps.db
    .selectFrom('tenants as t')
    .innerJoin('business_categories as c', 'c.id', 't.category_id')
    .leftJoin('subscriptions as s', (j) => j.onRef('s.tenant_id', '=', 't.id').on('s.status', 'in', ['trialing', 'active', 'past_due', 'suspended']))
    .leftJoin('plans as p', 'p.id', 's.plan_id')
    .leftJoin('loyalty_programs as lp', 'lp.tenant_id', 't.id')
    .leftJoin('loyalty_program_versions as v', 'v.id', 'lp.current_version_id')
    .select([
      't.id',
      't.name',
      't.slug',
      't.status',
      't.trial_ends_at',
      't.created_at',
      't.purged_at',
      'c.code as category_code',
      'c.name as category_name',
      'c.icon_key',
      'p.code as plan_code',
      's.status as subscription_status',
      'lp.status as program_status',
      'v.earning_model',
    ]);
  if (q.q) {
    const like = likePattern(q.q);
    const digits = q.q.replace(/\D/g, '');
    query = query.where((eb) =>
      eb.or([
        eb('t.name', 'ilike', like),
        eb('t.slug', 'ilike', like),
        ...(digits.length >= 4 ? [eb('t.phone_e164', 'like', `%${digits}%`)] : []),
        eb.exists(
          eb
            .selectFrom('tenant_memberships as m')
            .innerJoin('users as u', 'u.id', 'm.user_id')
            .select('m.id')
            .whereRef('m.tenant_id', '=', 't.id')
            .where('m.role', '=', 'owner')
            .where('u.email', 'ilike', like),
        ),
      ]),
    );
  }
  if (q.status) query = query.where('t.status', '=', q.status as TenantStatus);
  if (q.planCode) query = query.where('p.code', '=', q.planCode);
  if (q.categoryCode) query = query.where('c.code', '=', q.categoryCode);
  if (q.earningModel) query = query.where('v.earning_model', '=', q.earningModel as never);
  if (q.trialEndingWithinDays !== undefined) {
    query = query.where('t.status', '=', 'trial').where('t.trial_ends_at', '<=', new Date(now.getTime() + q.trialEndingWithinDays * 86_400_000));
  }
  const c = cursorFilter(q.cursor);
  if (c) query = query.where((eb) => eb.or([eb('t.created_at', '<', c.at), eb.and([eb('t.created_at', '=', c.at), eb('t.id', '<', c.id)])]));
  const rows = await query.orderBy('t.created_at', 'desc').orderBy('t.id', 'desc').limit(q.limit + 1).execute();
  const page = rows.slice(0, q.limit);
  const last = page[page.length - 1];
  return ok({
    items: page.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      status: r.status,
      purged: r.purged_at !== null,
      trialEndsAt: r.trial_ends_at,
      createdAt: r.created_at,
      category: { code: r.category_code, name: pickLocalized(r.category_name, locale), iconKey: r.icon_key },
      planCode: r.plan_code,
      subscriptionStatus: r.subscription_status,
      programStatus: r.program_status ?? 'none',
      earningModel: r.earning_model,
    })),
    nextCursor: rows.length > q.limit && last ? cursorOf(last.created_at, last.id) : null,
  });
}

/** GET /platform/tenants/{id}: everything A-04 shows except customer data (reason-gated, below). */
export async function getTenant(deps: PlatformDeps, id: string, locale: AppLocale, now: Date): Promise<Outcome<unknown>> {
  const t = await deps.db.selectFrom('tenants as t').innerJoin('business_categories as c', 'c.id', 't.category_id').selectAll('t').select(['c.code as category_code', 'c.name as category_name', 'c.icon_key']).where('t.id', '=', id).executeTakeFirst();
  if (!t) return rejected(404, 'TENANT_NOT_FOUND');
  // Reads below run in the tenant's context so the shared helpers (usage, entitlements, capabilities) apply as-is.
  return withTenantTx(deps.db, { tenantId: id, userId: null, actorType: 'system' }, async (tx) => {
    const [owners, usage, ent, caps, overrides, history, statusHistory, sub, invoices, program, versions] = await Promise.all([
      tx.selectFrom('v_member_profiles').select(['membership_id', 'user_id', 'display_name', 'email', 'status', 'role']).where('tenant_id', '=', id).where('role', '=', 'owner').execute(),
      currentUsage(tx, id),
      effectiveEntitlements(tx, id, now),
      effectiveCapabilities(tx, id, t.category_id),
      tx.selectFrom('tenant_capability_overrides').selectAll().where('tenant_id', '=', id).orderBy('capability').execute(),
      tx
        .selectFrom('tenant_category_history as h')
        .innerJoin('business_categories as f', 'f.id', 'h.from_category_id')
        .innerJoin('business_categories as c', 'c.id', 'h.to_category_id')
        .select(['h.id', 'h.created_at', 'h.actor_type', 'h.reason', 'f.code as from_code', 'c.code as to_code'])
        .where('h.tenant_id', '=', id)
        .orderBy('h.created_at', 'desc')
        .execute(),
      tx.selectFrom('audit_logs').select(['created_at', 'actor_type', 'reason', 'metadata']).where('tenant_id', '=', id).where('action', '=', 'tenant.status_changed').orderBy('created_at', 'desc').limit(50).execute(),
      tx
        .selectFrom('subscriptions as s')
        .innerJoin('plans as p', 'p.id', 's.plan_id')
        .select(['s.id', 's.status', 's.billing_interval', 's.price_minor', 's.currency', 's.trial_ends_at', 's.current_period_end', 's.cancel_at_period_end', 'p.code as plan_code', 'p.name as plan_name'])
        .where('s.tenant_id', '=', id)
        .orderBy('s.created_at', 'desc')
        .executeTakeFirst(),
      tx.selectFrom('invoices').select(['id', 'number', 'document_type', 'status', 'total_minor', 'amount_paid_minor', 'currency', 'issued_at']).where('tenant_id', '=', id).where('status', '!=', 'draft').orderBy('issued_at', 'desc').limit(10).execute(),
      tx.selectFrom('loyalty_programs').selectAll().where('tenant_id', '=', id).executeTakeFirst(),
      tx
        .selectFrom('loyalty_program_versions')
        .select(['id', 'version_no', 'earning_model', 'required_points', 'reward_type', 'reward_name', 'unit_label_plural', 'created_at'])
        .where('tenant_id', '=', id)
        .orderBy('version_no', 'desc')
        .execute(),
    ]);
    const rates = (await tenantRates(deps.db, now, id))[0] ?? null;
    const name = t.category_name as Localized;
    return ok({
      id: t.id,
      name: t.name,
      slug: t.slug,
      legalName: t.legal_name,
      taxIdentifier: t.tax_identifier,
      phone: t.phone_e164,
      contactEmail: t.contact_email,
      billingEmail: t.billing_email,
      status: t.status,
      statusChangedAt: t.status_changed_at,
      trialEndsAt: t.trial_ends_at,
      graceEndsAt: t.grace_ends_at,
      archivedAt: t.archived_at,
      purgedAt: t.purged_at,
      onboardingStep: t.onboarding_step,
      locale: t.locale,
      createdAt: t.created_at,
      category: { code: t.category_code, name: pickLocalized(name, locale), iconKey: t.icon_key },
      owners: owners.map((o) => ({ membershipId: o.membership_id, userId: o.user_id, name: o.display_name, email: o.email, status: o.status })),
      usage: Object.fromEntries(LIMIT_KEYS.map((k) => [k.replace('_limit', ''), { current: usage[k], limit: limitOf(ent, k) }])),
      entitlements: ent.values,
      subscription: sub
        ? { id: sub.id, status: sub.status, planCode: sub.plan_code, planName: sub.plan_name, interval: sub.billing_interval, priceMinor: Number(sub.price_minor), currency: sub.currency, trialEndsAt: sub.trial_ends_at, currentPeriodEnd: sub.current_period_end, cancelAtPeriodEnd: sub.cancel_at_period_end }
        : null,
      invoices: invoices.map((i) => ({ id: i.id, number: i.number, documentType: i.document_type, status: i.status, totalMinor: Number(i.total_minor), amountPaidMinor: Number(i.amount_paid_minor), currency: i.currency, issuedAt: i.issued_at })),
      capabilities: { effective: caps, overrides: overrides.map((o) => ({ capability: o.capability, enabled: o.enabled, reason: o.reason, updatedAt: o.updated_at })), available: CAPABILITIES },
      categoryHistory: history.map((h) => ({ id: h.id, at: h.created_at, actorType: h.actor_type, reason: h.reason, from: h.from_code, to: h.to_code })),
      statusHistory: statusHistory.map((s) => ({ at: s.created_at, actorType: s.actor_type, reason: s.reason, from: (s.metadata as { from?: string }).from ?? null, to: (s.metadata as { to?: string }).to ?? null })),
      loyalty: {
        status: program?.status ?? 'none',
        activatedAt: program?.activated_at ?? null,
        currentVersionId: program?.current_version_id ?? null,
        versions: versions.map((v) => ({ id: v.id, versionNo: v.version_no, earningModel: v.earning_model, requiredPoints: v.required_points, rewardType: v.reward_type, rewardName: v.reward_name, unitLabelPlural: v.unit_label_plural, createdAt: v.created_at })),
        rates,
      },
      wallet: await tenantWallet(tx, id),
    });
  });
}

/**
 * POST /platform/tenants/{id}/status (TOTP re-auth): platform-initiated transitions. "Only a verified
 * payment returns a tenant to active" (§14.2), so `active` is not offered. Billing admins may only use
 * billing transitions (suspend, cancel); archiving is super-admin only (ADR 0013).
 */
const PLATFORM_TARGETS: readonly TenantStatus[] = ['suspended', 'cancelled', 'archived'];
const BILLING_TARGETS: readonly TenantStatus[] = ['suspended', 'cancelled'];

export async function changeStatus(deps: PlatformDeps, actor: Actor, roles: readonly PlatformRoleName[], id: string, body: { status: TenantStatus; reason: string }): Promise<Outcome<unknown>> {
  if (!PLATFORM_TARGETS.includes(body.status)) return rejected(409, 'INVALID_TRANSITION', { to: body.status, reason: 'not_a_platform_transition' });
  if (!roles.includes('super_admin') && !BILLING_TARGETS.includes(body.status)) return rejected(403, 'FORBIDDEN', { reason: 'billing_transitions_only' });
  const exists = await deps.db.selectFrom('tenants').select('id').where('id', '=', id).executeTakeFirst();
  if (!exists) return rejected(404, 'TENANT_NOT_FOUND');
  return withTenantTx(deps.db, pctx(id, actor.userId), async (tx, now) => {
    const r = await transitionTenant(tx, { tenantId: id, to: body.status, reason: body.reason, now, actor: { type: 'platform', userId: actor.userId } });
    if (r.kind === 'rejected') return r;
    // Keep the live subscription in step with the business status.
    if (body.status === 'suspended') {
      await tx.updateTable('subscriptions').set({ status: 'suspended' }).where('tenant_id', '=', id).where('status', '=', 'past_due').execute();
    }
    if (body.status === 'cancelled') {
      await tx.updateTable('subscriptions').set({ status: 'cancelled', cancelled_at: now }).where('tenant_id', '=', id).where('status', 'in', ['trialing', 'active', 'past_due', 'suspended']).execute();
    }
    if (body.status === 'archived') {
      await tx.updateTable('subscriptions').set({ status: 'cancelled', cancelled_at: now }).where('tenant_id', '=', id).where('status', 'in', ['trialing', 'active', 'past_due', 'suspended']).execute();
      await tx.updateTable('subscriptions').set({ status: 'expired' }).where('tenant_id', '=', id).where('status', '=', 'incomplete').execute();
      await tx.updateTable('invoices').set({ status: 'void', voided_at: now, void_reason: 'tenant archived' }).where('tenant_id', '=', id).where('status', 'in', ['issued', 'uncollectible']).execute();
    }
    await platformAudit(tx, actor, { tenantId: id, action: 'platform.tenant_status_changed', targetType: 'tenant', targetId: id, reason: body.reason, metadata: r.body });
    return ok(r.body);
  });
}

/** PUT /platform/tenants/{id}/capabilities/{capability} (TOTP): `enabled: null` removes the override. */
export async function setCapability(deps: PlatformDeps, actor: Actor, id: string, capability: (typeof CAPABILITIES)[number], body: { enabled: boolean | null; reason: string }): Promise<Outcome<unknown>> {
  const t = await deps.db.selectFrom('tenants').select(['id', 'category_id']).where('id', '=', id).executeTakeFirst();
  if (!t) return rejected(404, 'TENANT_NOT_FOUND');
  return withTenantTx(deps.db, pctx(id, actor.userId), async (tx) => {
    const before = await effectiveCapabilities(tx, id, t.category_id);
    if (body.enabled === null) {
      await tx.deleteFrom('tenant_capability_overrides').where('tenant_id', '=', id).where('capability', '=', capability).execute();
    } else {
      const enabled = body.enabled;
      await tx
        .insertInto('tenant_capability_overrides')
        .values({ tenant_id: id, capability, enabled, reason: body.reason, set_by: actor.userId })
        .onConflict((oc) => oc.columns(['tenant_id', 'capability']).doUpdateSet({ enabled, reason: body.reason, set_by: actor.userId }))
        .execute();
    }
    const after = await effectiveCapabilities(tx, id, t.category_id);
    await platformAudit(tx, actor, { tenantId: id, action: 'tenant.capability_override_set', targetType: 'tenant', targetId: id, reason: body.reason, metadata: { capability, enabled: body.enabled, before, after } });
    return ok({ effective: after });
  });
}

// ───────────────────────────── reason-gated data (§5.9) ─────────────────────────────

/** Audit row FIRST, in the same transaction as the read (§5.9). */
async function audited<T>(deps: PlatformDeps, actor: Actor, tenantId: string, reason: string, resource: string, extra: Record<string, unknown>, read: (tx: Parameters<Parameters<typeof withTenantTx>[2]>[0]) => Promise<T>): Promise<Outcome<T>> {
  const exists = await deps.db.selectFrom('tenants').select('id').where('id', '=', tenantId).executeTakeFirst();
  if (!exists) return rejected(404, 'TENANT_NOT_FOUND');
  return withTenantTx(deps.db, pctx(tenantId, actor.userId), async (tx) => {
    await platformAudit(tx, actor, { tenantId, action: 'platform.tenant_data_read', targetType: 'tenant', targetId: tenantId, reason, metadata: { resource, ...extra } });
    return ok(await read(tx));
  });
}

export function tenantCustomers(deps: PlatformDeps, actor: Actor, tenantId: string, reason: string, q: { cursor?: string | undefined; limit: number; q?: string | undefined }) {
  return audited(deps, actor, tenantId, reason, 'customers', { q: q.q ?? null, cursor: q.cursor ?? null }, async (tx) => {
    let query = tx.selectFrom('customers').select(['id', 'member_code', 'first_name', 'last_name', 'phone_e164', 'status', 'source', 'last_visit_at', 'created_at']).where('tenant_id', '=', tenantId);
    if (q.q) {
      const like = likePattern(q.q);
      query = query.where((eb) => eb.or([eb('first_name', 'ilike', like), eb('last_name', 'ilike', like), eb('member_code', 'ilike', like)]));
    }
    const c = cursorFilter(q.cursor);
    if (c) query = query.where((eb) => eb.or([eb('created_at', '<', c.at), eb.and([eb('created_at', '=', c.at), eb('id', '<', c.id)])]));
    const rows = await query.orderBy('created_at', 'desc').orderBy('id', 'desc').limit(q.limit + 1).execute();
    const page = rows.slice(0, q.limit);
    const last = page[page.length - 1];
    return {
      items: page.map((r) => ({ id: r.id, memberCode: r.member_code, firstName: r.first_name, lastName: r.last_name, phoneMasked: maskPhone(r.phone_e164), status: r.status, source: r.source, lastVisitAt: r.last_visit_at, createdAt: r.created_at })),
      nextCursor: rows.length > q.limit && last ? cursorOf(last.created_at, last.id) : null,
    };
  });
}

export function tenantVisits(deps: PlatformDeps, actor: Actor, tenantId: string, reason: string, q: { cursor?: string | undefined; limit: number }) {
  return audited(deps, actor, tenantId, reason, 'visits', { cursor: q.cursor ?? null }, async (tx) => {
    let query = tx
      .selectFrom('visits as v')
      .innerJoin('branches as b', 'b.id', 'v.branch_id')
      .select(['v.id', 'v.occurred_at', 'v.points', 'v.status', 'v.void_effect', 'v.amount_minor', 'v.eligible_amount_minor', 'v.amount_source', 'v.review_status', 'v.review_flags', 'v.cooldown_overridden', 'v.currency', 'b.name as branch_name', 'v.customer_id'])
      .where('v.tenant_id', '=', tenantId);
    const c = cursorFilter(q.cursor);
    if (c) query = query.where((eb) => eb.or([eb('v.occurred_at', '<', c.at), eb.and([eb('v.occurred_at', '=', c.at), eb('v.id', '<', c.id)])]));
    const rows = await query.orderBy('v.occurred_at', 'desc').orderBy('v.id', 'desc').limit(q.limit + 1).execute();
    const page = rows.slice(0, q.limit);
    const last = page[page.length - 1];
    return {
      items: page.map((v) => ({
        id: v.id,
        occurredAt: v.occurred_at,
        points: v.points,
        status: v.status,
        voidEffect: v.void_effect,
        amountMinor: v.amount_minor === null ? null : Number(v.amount_minor),
        eligibleAmountMinor: v.eligible_amount_minor === null ? null : Number(v.eligible_amount_minor),
        amountSource: v.amount_source,
        reviewStatus: v.review_status,
        reviewFlags: v.review_flags,
        cooldownOverridden: v.cooldown_overridden,
        currency: v.currency,
        branchName: v.branch_name,
        customerId: v.customer_id,
      })),
      nextCursor: rows.length > q.limit && last ? cursorOf(last.occurred_at, last.id) : null,
    };
  });
}

export function tenantAudit(deps: PlatformDeps, actor: Actor, tenantId: string, reason: string, q: { cursor?: string | undefined; limit: number }) {
  return audited(deps, actor, tenantId, reason, 'audit', { cursor: q.cursor ?? null }, async (tx) => {
    let query = tx.selectFrom('audit_logs').select(['id', 'created_at', 'actor_type', 'actor_user_id', 'action', 'target_type', 'target_id', 'reason', 'metadata']).where('tenant_id', '=', tenantId);
    const c = cursorFilter(q.cursor);
    if (c) query = query.where((eb) => eb.or([eb('created_at', '<', c.at), eb.and([eb('created_at', '=', c.at), eb('id', '<', c.id)])]));
    const rows = await query.orderBy('created_at', 'desc').orderBy('id', 'desc').limit(q.limit + 1).execute();
    const page = rows.slice(0, q.limit);
    const last = page[page.length - 1];
    return {
      items: page.map((a) => ({ id: a.id, at: a.created_at, actorType: a.actor_type, actorUserId: a.actor_user_id, action: a.action, targetType: a.target_type, targetId: a.target_id, reason: a.reason, metadata: a.metadata })),
      nextCursor: rows.length > q.limit && last ? cursorOf(last.created_at, last.id) : null,
    };
  });
}

/** POST /platform/tenants/{id}/customers/{cid}/reveal-phone: one number, audited with the reason. */
export async function revealPhone(deps: PlatformDeps, actor: Actor, tenantId: string, customerId: string, reason: string): Promise<Outcome<{ phone: string | null }>> {
  const r = await audited(deps, actor, tenantId, reason, 'customer_phone', { customerId }, async (tx) => {
    const c = await tx.selectFrom('customers').select('phone_e164').where('tenant_id', '=', tenantId).where('id', '=', customerId).executeTakeFirst();
    if (c) await platformAudit(tx, actor, { tenantId, action: 'platform.customer_phone_revealed', targetType: 'customer', targetId: customerId, reason });
    return c ?? null;
  });
  if (r.kind === 'rejected') return r;
  if (!r.body) return rejected(404, 'CUSTOMER_NOT_FOUND');
  return ok({ phone: r.body.phone_e164 });
}

// ───────────────────────────── support category change (§14.6) ─────────────────────────────

export async function categoryPreview(deps: PlatformDeps, actor: Actor, tenantId: string, toCode: string, locale: AppLocale): Promise<Outcome<unknown>> {
  const exists = await deps.db.selectFrom('tenants').select('status').where('id', '=', tenantId).executeTakeFirst();
  if (!exists) return rejected(404, 'TENANT_NOT_FOUND');
  return withTenantTx(deps.db, pctx(tenantId, actor.userId), (tx) => previewIn(tx, tenantId, toCode, locale, true));
}

export async function categoryConfirm(deps: PlatformDeps, actor: Actor, tenantId: string, body: ConfirmInput & { reason: string }, locale: AppLocale): Promise<Outcome<unknown>> {
  const exists = await deps.db.selectFrom('tenants').select('id').where('id', '=', tenantId).executeTakeFirst();
  if (!exists) return rejected(404, 'TENANT_NOT_FOUND');
  return withTenantTx(deps.db, pctx(tenantId, actor.userId), async (tx) => {
    const t = await tx.selectFrom('tenants').select('status').where('id', '=', tenantId).forUpdate().executeTakeFirstOrThrow();
    if (t.status === 'archived') return rejected(409, 'INVALID_TRANSITION', { reason: 'archived' });
    return applyChange(tx, tenantId, body, locale, { type: 'platform', userId: actor.userId }, { ip: actor.ip, userAgent: actor.userAgent }, true);
  });
}
