import { sql, type Kysely, type Selectable, type Transaction } from 'kysely';
import { ok, pickLocalized, rejected, type AppLocale, type Outcome } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import { uniqueViolation } from '../../core/db/pg-errors.js';
import type { Database, PriceType, ServicesTable } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { uuidv7 } from '../../core/ids.js';
import { checkLimit, effectiveEntitlements, isOutcome, lockLimit, lockTenant, type TenantContext } from '../../core/tenancy/index.js';
import {
  activeDefinitions,
  describeDefinition,
  fromColumns,
  isRejection,
  referencedDefinitions,
  toColumns,
  type AttributeDefinition,
  type AttributeValue,
  type ValueColumns,
} from './attributes.js';
import type { CreateServiceBody, OnboardingServicesBody, UpdateServiceBody } from './services.schemas.js';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

type Tx = Transaction<Database>;
type ServiceRow = Selectable<ServicesTable>;

const ctxOf = (t: TenantContext, userId: string) => ({ tenantId: t.tenantId, userId, actorType: 'user' as const });

interface TenantFacts {
  categoryId: string;
  currency: string;
  locale: AppLocale;
  defs: AttributeDefinition[];
}

async function tenantFacts(tx: Tx, tenantId: string): Promise<TenantFacts> {
  const t = await tx.selectFrom('tenants').select(['category_id', 'currency', 'locale']).where('id', '=', tenantId).executeTakeFirstOrThrow();
  return { categoryId: t.category_id, currency: t.currency, locale: t.locale, defs: await activeDefinitions(tx, tenantId, t.category_id) };
}

// ───────────────────────────── validation (no writes) ─────────────────────────────

/** §13.8 price rules: fixed/from need a price; variable/free have none. */
function priceProblem(priceType: PriceType, priceMinor: number | null): Outcome<never> | null {
  const needs = priceType === 'fixed' || priceType === 'from';
  if (needs && priceMinor === null) return rejected(422, 'SERVICE_INVALID', { field: 'priceMinor', reason: 'price_required' });
  if (!needs && priceMinor !== null) return rejected(422, 'SERVICE_INVALID', { field: 'priceMinor', reason: 'price_not_allowed' });
  return null;
}

interface AttributePlan {
  upserts: { definitionId: string; columns: ValueColumns }[];
  deletes: string[];
}

/**
 * Validates attribute changes against the ACTIVE definitions before anything is written (a rejected
 * outcome still commits, §3.4). Every required active definition must have a value afterwards —
 * on creation and on any later edit of the service (§14.6 "the next edit requires them").
 */
function planAttributes(defs: AttributeDefinition[], input: Record<string, AttributeValue | null>, presentDefinitionIds: Set<string>): AttributePlan | Outcome<never> {
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const plan: AttributePlan = { upserts: [], deletes: [] };
  const present = new Set(presentDefinitionIds);
  for (const [key, raw] of Object.entries(input)) {
    const def = byKey.get(key);
    if (!def) return rejected(422, 'ATTRIBUTE_INVALID', { key, reason: 'unknown' });
    if (raw === null) {
      plan.deletes.push(def.id);
      present.delete(def.id);
      continue;
    }
    const columns = toColumns(def, raw);
    if (isRejection(columns)) return columns;
    plan.upserts.push({ definitionId: def.id, columns });
    present.add(def.id);
  }
  const missing = defs.find((d) => d.isRequired && !present.has(d.id));
  if (missing) return rejected(422, 'ATTRIBUTE_INVALID', { key: missing.key, reason: 'required' });
  return plan;
}

async function staffProblem(tx: Tx, tenantId: string, ids: string[] | undefined): Promise<Outcome<never> | null> {
  if (!ids?.length) return null;
  const unique = [...new Set(ids)];
  const found = await tx.selectFrom('staff_members').select('id').where('tenant_id', '=', tenantId).where('id', 'in', unique).where('status', '=', 'active').execute();
  if (found.length !== unique.length) return rejected(422, 'STAFF_MEMBER_INVALID', { field: 'staffMemberIds' });
  return null;
}

async function nameTaken(tx: Tx, tenantId: string, name: string, exceptId?: string): Promise<boolean> {
  let q = tx.selectFrom('services').select('id').where('tenant_id', '=', tenantId).where('name', '=', name);
  if (exceptId) q = q.where('id', '!=', exceptId);
  return (await q.executeTakeFirst()) !== undefined;
}

export const countActiveServices = (tx: Tx, tenantId: string) => async () =>
  (await tx.selectFrom('services').select(sql<number>`count(*)::int`.as('n')).where('tenant_id', '=', tenantId).where('status', '=', 'active').executeTakeFirstOrThrow()).n;

// ───────────────────────────── writes ─────────────────────────────

async function applyAttributes(tx: Tx, tenantId: string, serviceId: string, plan: AttributePlan): Promise<void> {
  if (plan.deletes.length) {
    await tx.deleteFrom('service_attribute_values').where('tenant_id', '=', tenantId).where('service_id', '=', serviceId).where('definition_id', 'in', plan.deletes).execute();
  }
  for (const u of plan.upserts) {
    await tx
      .insertInto('service_attribute_values')
      .values({ tenant_id: tenantId, service_id: serviceId, definition_id: u.definitionId, ...u.columns })
      .onConflict((oc) => oc.columns(['service_id', 'definition_id']).doUpdateSet(u.columns))
      .execute();
  }
}

async function replaceStaff(tx: Tx, tenantId: string, serviceId: string, ids: string[]): Promise<void> {
  await tx.deleteFrom('service_staff').where('tenant_id', '=', tenantId).where('service_id', '=', serviceId).execute();
  const unique = [...new Set(ids)];
  if (unique.length) {
    await tx.insertInto('service_staff').values(unique.map((staff_member_id) => ({ tenant_id: tenantId, service_id: serviceId, staff_member_id }))).execute();
  }
}

/** A concurrent insert can still win the unique race after the pre-check: same answer. */
async function mapNameRace<T>(run: () => Promise<Outcome<T>>): Promise<Outcome<T>> {
  try {
    return await run();
  } catch (err) {
    if (uniqueViolation(err) === 'services_tenant_id_name_key') return rejected(409, 'NAME_TAKEN', { field: 'name' });
    throw err;
  }
}

// ───────────────────────────── views ─────────────────────────────

export async function serviceViews(tx: Tx, tenantId: string, rows: ServiceRow[], facts: TenantFacts, locale: AppLocale) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [values, staff, referenced] = await Promise.all([
    tx.selectFrom('service_attribute_values').selectAll().where('tenant_id', '=', tenantId).where('service_id', 'in', ids).execute(),
    tx.selectFrom('service_staff').select(['service_id', 'staff_member_id']).where('tenant_id', '=', tenantId).where('service_id', 'in', ids).execute(),
    referencedDefinitions(tx, tenantId),
  ]);
  const active = new Set(facts.defs.map((d) => d.id));
  return rows.map((s) => {
    const attributes: Record<string, AttributeValue | null> = {};
    const previous: { definitionId: string; key: string; label: string | null; value: AttributeValue | null }[] = [];
    for (const v of values.filter((x) => x.service_id === s.id)) {
      const def = referenced.get(v.definition_id);
      if (!def) continue;
      if (active.has(def.id)) attributes[def.key] = fromColumns(def, v);
      else previous.push({ definitionId: def.id, key: def.key, label: pickLocalized(def.label, locale), value: fromColumns(def, v) });
    }
    const missing = facts.defs.filter((d) => d.isRequired && !(d.key in attributes)).map((d) => d.key);
    return {
      id: s.id,
      name: s.name,
      description: s.description,
      priceType: s.price_type,
      priceMinor: s.price_minor === null ? null : Number(s.price_minor),
      currency: facts.currency,
      durationMinutes: s.duration_minutes,
      status: s.status,
      displayOrder: s.display_order,
      sourceTemplateId: s.source_template_id,
      staffMemberIds: staff.filter((x) => x.service_id === s.id).map((x) => x.staff_member_id),
      attributes,
      previousCategoryAttributes: previous,
      missingAttributes: missing,
      detailsIncomplete: missing.length > 0,
    };
  });
}
export type ServiceView = Awaited<ReturnType<typeof serviceViews>>[number];

/** GET /t/{slug}/services: services plus the active attribute definitions for the editor. */
export async function listServices(db: Kysely<Database>, t: TenantContext, userId: string, q: { status?: 'active' | 'archived' | undefined; locale: AppLocale }) {
  return withTenantTx(db, ctxOf(t, userId), async (tx) => {
    const facts = await tenantFacts(tx, t.tenantId);
    let query = tx.selectFrom('services').selectAll().where('tenant_id', '=', t.tenantId);
    if (q.status) query = query.where('status', '=', q.status);
    const rows = await query.orderBy('display_order').orderBy('name').execute();
    return ok({
      items: await serviceViews(tx, t.tenantId, rows, facts, q.locale),
      attributeDefinitions: facts.defs.map((d) => describeDefinition(d, q.locale)),
      nextCursor: null,
    });
  });
}

interface NewService {
  sourceTemplateId: string | null;
  name: string;
  description: string | null;
  priceType: PriceType;
  priceMinor: number | null;
  durationMinutes: number | null;
  status: 'active' | 'archived';
  displayOrder: number;
}

async function insertService(tx: Tx, tenantId: string, s: NewService): Promise<ServiceRow> {
  return tx
    .insertInto('services')
    .values({
      id: uuidv7(),
      tenant_id: tenantId,
      name: s.name,
      description: s.description,
      price_type: s.priceType,
      price_minor: s.priceMinor,
      duration_minutes: s.durationMinutes,
      status: s.status,
      display_order: s.displayOrder,
      source_template_id: s.sourceTemplateId,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
}

async function nextDisplayOrder(tx: Tx, tenantId: string): Promise<number> {
  const r = await tx.selectFrom('services').select(sql<number>`coalesce(max(display_order) + 1, 0)::int`.as('n')).where('tenant_id', '=', tenantId).executeTakeFirstOrThrow();
  return r.n;
}

/** POST /t/{slug}/services (plan §19.4). */
export function createService(db: Kysely<Database>, t: TenantContext, userId: string, body: CreateServiceBody, meta: RequestMeta) {
  return mapNameRace(() =>
    withTenantTx(db, ctxOf(t, userId), async (tx, now): Promise<Outcome<{ service: ServiceView }>> => {
      const locked = await lockTenant(tx, t.tenantId, 'operate');
      if (isOutcome(locked)) return locked;
      const facts = await tenantFacts(tx, t.tenantId);
      const status = body.status ?? 'active';
      if (status === 'active') {
        const limited = await checkLimit(tx, t.tenantId, 'services_limit', () => effectiveEntitlements(tx, t.tenantId, now), countActiveServices(tx, t.tenantId));
        if (limited) return limited;
      }
      if (body.sourceTemplateId) {
        const tpl = await tx.selectFrom('category_service_templates').select('id').where('id', '=', body.sourceTemplateId).where('category_id', '=', facts.categoryId).executeTakeFirst();
        if (!tpl) return rejected(422, 'SERVICE_INVALID', { field: 'sourceTemplateId', reason: 'template' });
      }
      const priceMinor = body.priceMinor ?? null;
      const price = priceProblem(body.priceType, priceMinor);
      if (price) return price;
      const staff = await staffProblem(tx, t.tenantId, body.staffMemberIds);
      if (staff) return staff;
      const attrs = planAttributes(facts.defs, body.attributes ?? {}, new Set());
      if (isRejection(attrs)) return attrs;
      if (await nameTaken(tx, t.tenantId, body.name)) return rejected(409, 'NAME_TAKEN', { field: 'name' });

      const row = await insertService(tx, t.tenantId, {
        sourceTemplateId: body.sourceTemplateId ?? null,
        name: body.name,
        description: body.description ?? null,
        priceType: body.priceType,
        priceMinor,
        durationMinutes: body.durationMinutes ?? null,
        status,
        displayOrder: body.displayOrder ?? (await nextDisplayOrder(tx, t.tenantId)),
      });
      await applyAttributes(tx, t.tenantId, row.id, attrs);
      if (body.staffMemberIds) await replaceStaff(tx, t.tenantId, row.id, body.staffMemberIds);
      await recordAudit(tx, { tenantId: t.tenantId, actorType: 'user', actorUserId: userId, actorMembershipId: t.membershipId, action: 'service.created', targetType: 'service', targetId: row.id, ...meta });
      const [view] = await serviceViews(tx, t.tenantId, [row], facts, facts.locale);
      return ok({ service: view! }, 201);
    }),
  );
}

/** PATCH /t/{slug}/services/{id}. Re-activating counts against services_limit. */
export function updateService(db: Kysely<Database>, t: TenantContext, userId: string, id: string, body: UpdateServiceBody, meta: RequestMeta) {
  return mapNameRace(() =>
    withTenantTx(db, ctxOf(t, userId), async (tx, now): Promise<Outcome<{ service: ServiceView }>> => {
      const locked = await lockTenant(tx, t.tenantId, 'operate');
      if (isOutcome(locked)) return locked;
      const current = await tx.selectFrom('services').selectAll().where('tenant_id', '=', t.tenantId).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!current) return rejected(404, 'SERVICE_NOT_FOUND');
      const facts = await tenantFacts(tx, t.tenantId);

      if (body.status === 'active' && current.status === 'archived') {
        const limited = await checkLimit(tx, t.tenantId, 'services_limit', () => effectiveEntitlements(tx, t.tenantId, now), countActiveServices(tx, t.tenantId));
        if (limited) return limited;
      }
      // §11.4: the current program version's free-service reward must stay an active service.
      if (body.status === 'archived' && current.status === 'active') {
        const inReward = await tx
          .selectFrom('loyalty_programs as p')
          .innerJoin('loyalty_program_versions as v', (j) => j.onRef('v.tenant_id', '=', 'p.tenant_id').onRef('v.id', '=', 'p.current_version_id'))
          .select('v.id')
          .where('p.tenant_id', '=', t.tenantId)
          .where('v.reward_service_id', '=', id)
          .executeTakeFirst();
        if (inReward) return rejected(409, 'SERVICE_IN_ACTIVE_REWARD');
      }

      const priceType = body.priceType ?? current.price_type;
      const needsPrice = priceType === 'fixed' || priceType === 'from';
      const currentPrice = current.price_minor === null ? null : Number(current.price_minor);
      const priceMinor = body.priceMinor !== undefined ? body.priceMinor : needsPrice ? currentPrice : null;
      const price = priceProblem(priceType, priceMinor);
      if (price) return price;
      const staff = await staffProblem(tx, t.tenantId, body.staffMemberIds);
      if (staff) return staff;

      const activeIds = new Set(facts.defs.map((d) => d.id));
      const stored = await tx.selectFrom('service_attribute_values').select('definition_id').where('tenant_id', '=', t.tenantId).where('service_id', '=', id).execute();
      const present = new Set(stored.map((v) => v.definition_id).filter((d) => activeIds.has(d)));
      const attrs = planAttributes(facts.defs, body.attributes ?? {}, present);
      if (isRejection(attrs)) return attrs;
      if (body.name !== undefined && (await nameTaken(tx, t.tenantId, body.name, id))) return rejected(409, 'NAME_TAKEN', { field: 'name' });

      const row = await tx
        .updateTable('services')
        .set({
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          price_type: priceType,
          price_minor: priceMinor,
          ...(body.durationMinutes !== undefined ? { duration_minutes: body.durationMinutes } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.displayOrder !== undefined ? { display_order: body.displayOrder } : {}),
        })
        .where('tenant_id', '=', t.tenantId)
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await applyAttributes(tx, t.tenantId, id, attrs);
      if (body.staffMemberIds) await replaceStaff(tx, t.tenantId, id, body.staffMemberIds);
      await recordAudit(tx, {
        tenantId: t.tenantId,
        actorType: 'user',
        actorUserId: userId,
        actorMembershipId: t.membershipId,
        action: body.status === 'archived' && current.status === 'active' ? 'service.archived' : 'service.updated',
        targetType: 'service',
        targetId: id,
        metadata: { fields: Object.keys(body).sort() },
        ...meta,
      });
      const [view] = await serviceViews(tx, t.tenantId, [row], facts, facts.locale);
      return ok({ service: view! });
    }),
  );
}

/**
 * DELETE /t/{slug}/services/{id}/attribute-values/{definitionId} (§14.6). Active values: services:manage,
 * never for a required definition. Hidden values of a former category: owner only. Always audited.
 */
export async function deleteAttributeValue(db: Kysely<Database>, t: TenantContext, userId: string, serviceId: string, definitionId: string, meta: RequestMeta) {
  return withTenantTx(db, ctxOf(t, userId), async (tx): Promise<Outcome<null>> => {
    const locked = await lockTenant(tx, t.tenantId, 'operate');
    if (isOutcome(locked)) return locked;
    const value = await tx
      .selectFrom('service_attribute_values')
      .selectAll()
      .where('tenant_id', '=', t.tenantId)
      .where('service_id', '=', serviceId)
      .where('definition_id', '=', definitionId)
      .executeTakeFirst();
    if (!value) return rejected(404, 'SERVICE_NOT_FOUND', { reason: 'attribute_value' });
    const facts = await tenantFacts(tx, t.tenantId);
    const active = facts.defs.find((d) => d.id === definitionId);
    if (!active && t.role !== 'owner') return rejected(403, 'FORBIDDEN', { reason: 'owner_only' });
    if (active?.isRequired) return rejected(422, 'ATTRIBUTE_INVALID', { key: active.key, reason: 'required' });
    const def = (await referencedDefinitions(tx, t.tenantId)).get(definitionId)!;
    await tx.deleteFrom('service_attribute_values').where('tenant_id', '=', t.tenantId).where('service_id', '=', serviceId).where('definition_id', '=', definitionId).execute();
    await recordAudit(tx, {
      tenantId: t.tenantId,
      actorType: 'user',
      actorUserId: userId,
      actorMembershipId: t.membershipId,
      action: 'service.attribute_value_deleted',
      targetType: 'service',
      targetId: serviceId,
      metadata: { definitionId, key: def.key, hidden: !active, value: fromColumns(def, value) },
      ...meta,
    });
    return ok(null, 204);
  });
}

/**
 * Pending businesses have no plan yet (fail-closed entitlements, ADR 0005), but onboarding creates
 * services before the plan step (§14.1). They may create up to the SMALLEST services_limit among the
 * active public plans, so any plan they then choose accommodates them (ADR 0006).
 */
async function onboardingServicesAllowance(tx: Tx): Promise<number | null> {
  const rows = await tx
    .selectFrom('plan_entitlements as e')
    .innerJoin('plans as p', 'p.id', 'e.plan_id')
    .select('e.value')
    .where('e.key', '=', 'services_limit')
    .where('p.status', '=', 'active')
    .where('p.is_public', '=', true)
    .execute();
  const limits = rows.map((r) => r.value).filter((v): v is number => typeof v === 'number');
  return limits.length ? Math.min(...limits) : null;
}

/** POST /t/{slug}/onboarding/services (owner · onboarding): template picks + custom services. */
export async function createOnboardingServices(db: Kysely<Database>, t: TenantContext, userId: string, body: OnboardingServicesBody, meta: RequestMeta) {
  return mapNameRace(() =>
    withTenantTx(db, ctxOf(t, userId), async (tx): Promise<Outcome<{ services: ServiceView[] }>> => {
      // FOR UPDATE: two submits of the setup step are serialized, so the check below cannot be raced.
      const locked = await lockTenant(tx, t.tenantId, 'onboarding', 'update');
      if (isOutcome(locked)) return locked;
      // The setup step runs once; later services are added from the Services page (a re-submit would duplicate them).
      if ((await countActiveServices(tx, t.tenantId)()) > 0) return rejected(409, 'INVALID_TRANSITION', { reason: 'services_exist' });
      const facts = await tenantFacts(tx, t.tenantId);

      const templateIds = [...new Set(body.fromTemplates.map((f) => f.templateId))];
      const templates = templateIds.length
        ? await tx.selectFrom('category_service_templates').selectAll().where('id', 'in', templateIds).where('category_id', '=', facts.categoryId).execute()
        : [];
      const planned: (NewService & { attributes: Record<string, AttributeValue | null> })[] = [];
      for (const f of body.fromTemplates) {
        const tpl = templates.find((x) => x.id === f.templateId);
        if (!tpl) return rejected(422, 'SERVICE_INVALID', { field: 'templateId', reason: 'template', templateId: f.templateId });
        const priceType = f.priceType ?? tpl.price_type;
        const needsPrice = priceType === 'fixed' || priceType === 'from';
        planned.push({
          sourceTemplateId: tpl.id,
          name: f.name ?? pickLocalized(tpl.name, facts.locale)!.slice(0, 80),
          description: pickLocalized(tpl.description, facts.locale),
          priceType,
          priceMinor: f.priceMinor !== undefined ? f.priceMinor : needsPrice && tpl.default_price_minor !== null ? Number(tpl.default_price_minor) : null,
          durationMinutes: f.durationMinutes !== undefined ? f.durationMinutes : tpl.default_duration_minutes,
          status: 'active',
          displayOrder: 0,
          attributes: f.attributes ?? {},
        });
      }
      for (const c of body.custom) {
        planned.push({
          sourceTemplateId: null,
          name: c.name,
          description: c.description ?? null,
          priceType: c.priceType,
          priceMinor: c.priceMinor ?? null,
          durationMinutes: c.durationMinutes ?? null,
          status: 'active',
          displayOrder: 0,
          attributes: c.attributes ?? {},
        });
      }

      // Validate everything before the first write.
      const seen = new Set<string>();
      const plans: AttributePlan[] = [];
      for (const p of planned) {
        if (seen.has(p.name.toLowerCase()) || (await nameTaken(tx, t.tenantId, p.name))) return rejected(409, 'NAME_TAKEN', { field: 'name', name: p.name });
        seen.add(p.name.toLowerCase());
        const price = priceProblem(p.priceType, p.priceMinor);
        if (price) return rejected(422, 'SERVICE_INVALID', { ...(price.kind === 'rejected' ? price.detail : {}), name: p.name });
        const attrs = planAttributes(facts.defs, p.attributes, new Set());
        if (isRejection(attrs)) return attrs;
        plans.push(attrs);
      }
      await lockLimit(tx, t.tenantId, 'services_limit');
      const allowance = await onboardingServicesAllowance(tx);
      const current = await countActiveServices(tx, t.tenantId)();
      if (allowance !== null && current + planned.length > allowance) {
        return rejected(402, 'PLAN_LIMIT_REACHED', { key: 'services_limit', limit: allowance, current });
      }

      let order = await nextDisplayOrder(tx, t.tenantId);
      const rows: ServiceRow[] = [];
      for (const [i, p] of planned.entries()) {
        const row = await insertService(tx, t.tenantId, { ...p, displayOrder: order++ });
        await applyAttributes(tx, t.tenantId, row.id, plans[i]!);
        rows.push(row);
      }
      await tx
        .updateTable('tenants')
        .set({ onboarding_step: 'plan' })
        .where('id', '=', t.tenantId)
        .where('onboarding_step', 'in', ['business_details', 'services'])
        .execute();
      await recordAudit(tx, {
        tenantId: t.tenantId,
        actorType: 'user',
        actorUserId: userId,
        actorMembershipId: t.membershipId,
        action: 'onboarding.services_created',
        targetType: 'tenant',
        targetId: t.tenantId,
        metadata: { count: rows.length, fromTemplates: body.fromTemplates.length },
        ...meta,
      });
      return ok({ services: await serviceViews(tx, t.tenantId, rows, facts, facts.locale) }, 201);
    }),
  );
}
