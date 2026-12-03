import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import { ok, rejected, type Outcome } from '@lp/contracts';
import type { Database } from '../../core/db/schema.js';
import { uniqueViolation } from '../../core/db/pg-errors.js';
import { platformAudit, type Actor, type PlatformDeps } from './common.js';

/**
 * Business categories as data (plan §3.6, §9.3, §24 A-15): categories, service templates, loyalty
 * templates and attribute definitions, created and edited by platform admins without a deployment.
 * Codes are immutable after creation; templates are validated like tenant inputs; changes affect future
 * onboarding only; retiring hides a category from sign-up (TOTP re-auth at the route).
 */
type Tx = Transaction<Database>;

const text = (max: number) => z.string().trim().min(1).max(max);
export const Localized = (max = 120) => z.strictObject({ fr: text(max), ar: text(max).optional(), en: text(max).optional() });
const minor = z.number().int().min(0).max(999_999_999_999);
export const CAPABILITIES = ['service_attributes', 'appointments', 'vehicles', 'prepaid_packages', 'product_sales'] as const;

export const CategoryBody = z.strictObject({
  code: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
  name: Localized(),
  description: Localized(500).nullable().optional(),
  iconKey: z.string().regex(/^[a-z0-9-]{1,40}$/),
  status: z.enum(['active', 'hidden', 'retired']).optional(),
  unitLabelSingular: Localized(40),
  unitLabelPlural: Localized(40),
  capabilities: z.array(z.enum(CAPABILITIES)).max(5).optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
});
export const CategoryPatch = CategoryBody.omit({ code: true }).partial().extend({ reason: z.string().trim().max(500).optional() });

export const ServiceTemplateBody = z
  .strictObject({
    name: Localized(),
    description: Localized(500).nullable().optional(),
    priceType: z.enum(['fixed', 'from', 'variable', 'free']),
    defaultPriceMinor: minor.nullable().optional(),
    defaultDurationMinutes: z.number().int().min(1).max(1440).nullable().optional(),
    loyaltyEligible: z.boolean().optional(),
    loyaltyPoints: z.number().int().min(1).max(1000).nullable().optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  })
  .refine((b) => (b.priceType === 'fixed' || b.priceType === 'from') === (b.defaultPriceMinor !== null && b.defaultPriceMinor !== undefined), { path: ['defaultPriceMinor'], message: 'required for fixed and from prices only' });

const loyaltyFields = {
  code: z.string().regex(/^[a-z0-9_]{2,40}$/),
  isDefault: z.boolean().optional(),
  name: Localized(),
  earningModel: z.enum(['per_visit', 'per_service', 'per_amount']),
  pointsPerVisit: z.number().int().min(1).max(1000).nullable().optional(),
  amountUnitMinor: z.number().int().min(1).max(999_999_999).nullable().optional(),
  pointsPerAmountUnit: z.number().int().min(1).max(1000).nullable().optional(),
  maxPointsPerVisit: z.number().int().min(1).max(100_000).nullable().optional(),
  amountReviewThresholdMinor: z.number().int().min(1).max(999_999_999).nullable().optional(),
  requiredPoints: z.number().int().min(1).max(10_000),
  rewardType: z.enum(['free_service', 'discount_percent', 'discount_amount', 'custom']),
  rewardName: Localized(),
  rewardServiceTemplateId: z.uuid().nullable().optional(),
  rewardDiscountBp: z.number().int().min(1).max(10_000).nullable().optional(),
  rewardAmountMinor: z.number().int().min(1).max(999_999_999).nullable().optional(),
  rewardValidityDays: z.number().int().min(1).max(730).nullable().optional(),
  minMinutesBetweenVisits: z.number().int().min(0).max(10_080).optional(),
  unitLabelSingular: Localized(40).nullable().optional(),
  unitLabelPlural: Localized(40).nullable().optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
};
type LoyaltyTemplate = z.infer<z.ZodObject<typeof loyaltyFields>>;

/** Same rules as a tenant program version (§9.7): fields by earning model and by reward type, cap ≤ 10 × threshold. */
function loyaltyProblems(b: LoyaltyTemplate): { path: string; message: string }[] {
  const p: { path: string; message: string }[] = [];
  const has = (v: unknown) => v !== null && v !== undefined;
  if (b.earningModel === 'per_visit' && !has(b.pointsPerVisit)) p.push({ path: 'pointsPerVisit', message: 'required for per_visit' });
  if (b.earningModel !== 'per_visit' && has(b.pointsPerVisit)) p.push({ path: 'pointsPerVisit', message: 'only for per_visit' });
  if (b.earningModel === 'per_amount') {
    for (const k of ['amountUnitMinor', 'pointsPerAmountUnit', 'maxPointsPerVisit'] as const) if (!has(b[k])) p.push({ path: k, message: 'required for per_amount' });
  } else {
    for (const k of ['amountUnitMinor', 'pointsPerAmountUnit', 'amountReviewThresholdMinor'] as const) if (has(b[k])) p.push({ path: k, message: 'only for per_amount' });
    if (b.earningModel === 'per_visit' && has(b.maxPointsPerVisit)) p.push({ path: 'maxPointsPerVisit', message: 'not for per_visit' });
  }
  if (has(b.maxPointsPerVisit) && b.maxPointsPerVisit! > b.requiredPoints * 10) p.push({ path: 'maxPointsPerVisit', message: 'at most 10 × the threshold' });
  if (b.rewardType === 'free_service' && !has(b.rewardServiceTemplateId)) p.push({ path: 'rewardServiceTemplateId', message: 'required for a free service' });
  if (b.rewardType !== 'free_service' && has(b.rewardServiceTemplateId)) p.push({ path: 'rewardServiceTemplateId', message: 'only for a free service' });
  if ((b.rewardType === 'discount_percent') !== has(b.rewardDiscountBp)) p.push({ path: 'rewardDiscountBp', message: 'only and always for a percent discount' });
  if ((b.rewardType === 'discount_amount') !== has(b.rewardAmountMinor)) p.push({ path: 'rewardAmountMinor', message: 'only and always for an amount discount' });
  return p;
}
export const LoyaltyTemplateBody = z.strictObject(loyaltyFields);

export const AttributeBody = z
  .strictObject({
    key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
    label: Localized(),
    helpText: Localized(300).nullable().optional(),
    dataType: z.enum(['text', 'integer', 'decimal', 'boolean', 'enum']),
    enumOptions: z
      .array(z.strictObject({ value: z.string().regex(/^[a-z0-9_]{1,40}$/), label: Localized(80) }))
      .min(1)
      .max(50)
      .refine((o) => new Set(o.map((x) => x.value)).size === o.length, 'duplicate option values')
      .nullable()
      .optional(),
    isRequired: z.boolean().optional(),
    status: z.enum(['active', 'retired']).optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  })
  .refine((b) => (b.dataType === 'enum') === !!b.enumOptions, { path: ['enumOptions'], message: 'required for enum attributes only' });
export const AttributePatch = z
  .strictObject({
    label: Localized().optional(),
    helpText: Localized(300).nullable().optional(),
    enumOptions: z.array(z.strictObject({ value: z.string().regex(/^[a-z0-9_]{1,40}$/), label: Localized(80) })).min(1).max(50).optional(),
    isRequired: z.boolean().optional(),
    status: z.enum(['active', 'retired']).optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  })
  .strict();

const json = (v: unknown) => (v === undefined ? undefined : v === null ? null : JSON.stringify(v));
const dbProblem = (err: unknown): Outcome<never> | null => {
  const e = err as { code?: string; constraint?: string };
  if (uniqueViolation(err) !== undefined) return rejected(409, 'NAME_TAKEN', { constraint: e.constraint ?? null });
  if (e.code === '23514' || e.code === '23503') return rejected(422, 'TEMPLATE_INVALID', { constraint: e.constraint ?? null });
  return null;
};
async function guarded<T>(fn: () => Promise<Outcome<T>>): Promise<Outcome<T>> {
  try {
    return await fn();
  } catch (err) {
    const p = dbProblem(err);
    if (p) return p;
    throw err;
  }
}

// ───────────────────────────── reads ─────────────────────────────

export async function listCategories(deps: PlatformDeps) {
  const rows = await deps.db
    .selectFrom('business_categories as c')
    .select([
      'c.id',
      'c.code',
      'c.name',
      'c.icon_key',
      'c.status',
      'c.capabilities',
      'c.sort_order',
      sql<number>`(select count(*)::int from tenants t where t.category_id = c.id and t.status <> 'archived')`.as('tenants'),
      sql<number>`(select count(*)::int from category_service_templates s where s.category_id = c.id)`.as('service_templates'),
      sql<number>`(select count(*)::int from category_loyalty_templates l where l.category_id = c.id)`.as('loyalty_templates'),
      sql<number>`(select count(*)::int from service_attribute_definitions a where a.category_id = c.id and a.status = 'active')`.as('attributes'),
    ])
    .orderBy('c.sort_order')
    .orderBy('c.code')
    .execute();
  return ok({ items: rows.map((c) => ({ id: c.id, code: c.code, name: c.name, iconKey: c.icon_key, status: c.status, capabilities: c.capabilities, sortOrder: c.sort_order, tenants: c.tenants, serviceTemplates: c.service_templates, loyaltyTemplates: c.loyalty_templates, attributes: c.attributes })) });
}

export async function getCategory(deps: PlatformDeps, id: string): Promise<Outcome<unknown>> {
  const c = await deps.db.selectFrom('business_categories').selectAll().where('id', '=', id).executeTakeFirst();
  if (!c) return rejected(404, 'CATEGORY_NOT_FOUND');
  const [services, loyalty, attributes, tenants] = await Promise.all([
    deps.db.selectFrom('category_service_templates').selectAll().where('category_id', '=', id).orderBy('sort_order').orderBy('created_at').execute(),
    deps.db.selectFrom('category_loyalty_templates').selectAll().where('category_id', '=', id).orderBy('sort_order').orderBy('created_at').execute(),
    deps.db.selectFrom('service_attribute_definitions').selectAll().where('category_id', '=', id).orderBy('sort_order').orderBy('created_at').execute(),
    deps.db.selectFrom('tenants').select(sql<number>`count(*)::int`.as('n')).where('category_id', '=', id).where('status', '!=', 'archived').executeTakeFirstOrThrow(),
  ]);
  const n = (v: string | null) => (v === null ? null : Number(v));
  return ok({
    id: c.id,
    code: c.code,
    name: c.name,
    description: c.description,
    iconKey: c.icon_key,
    status: c.status,
    unitLabelSingular: c.default_unit_label_singular,
    unitLabelPlural: c.default_unit_label_plural,
    capabilities: c.capabilities,
    sortOrder: c.sort_order,
    tenants: tenants.n,
    serviceTemplates: services.map((s) => ({ id: s.id, name: s.name, description: s.description, priceType: s.price_type, defaultPriceMinor: n(s.default_price_minor), defaultDurationMinutes: s.default_duration_minutes, loyaltyEligible: s.loyalty_eligible, loyaltyPoints: s.loyalty_points, sortOrder: s.sort_order })),
    loyaltyTemplates: loyalty.map((l) => ({
      id: l.id,
      code: l.code,
      isDefault: l.is_default,
      name: l.name,
      earningModel: l.earning_model,
      pointsPerVisit: l.points_per_visit,
      amountUnitMinor: n(l.amount_unit_minor),
      pointsPerAmountUnit: l.points_per_amount_unit,
      maxPointsPerVisit: l.max_points_per_visit,
      amountReviewThresholdMinor: n(l.amount_review_threshold_minor),
      requiredPoints: l.required_points,
      rewardType: l.reward_type,
      rewardName: l.reward_name,
      rewardServiceTemplateId: l.reward_service_template_id,
      rewardDiscountBp: l.reward_discount_bp,
      rewardAmountMinor: n(l.reward_amount_minor),
      rewardValidityDays: l.reward_validity_days,
      minMinutesBetweenVisits: l.min_minutes_between_visits,
      unitLabelSingular: l.unit_label_singular,
      unitLabelPlural: l.unit_label_plural,
      sortOrder: l.sort_order,
    })),
    attributes: attributes.map((a) => ({ id: a.id, key: a.key, label: a.label, helpText: a.help_text, dataType: a.data_type, enumOptions: a.enum_options, isRequired: a.is_required, status: a.status, sortOrder: a.sort_order })),
  });
}

// ───────────────────────────── categories ─────────────────────────────

export function createCategory(deps: PlatformDeps, actor: Actor, b: z.infer<typeof CategoryBody>): Promise<Outcome<unknown>> {
  return guarded(() =>
    deps.db.transaction().execute(async (tx) => {
      const row = await tx
        .insertInto('business_categories')
        .values({
          code: b.code,
          name: json(b.name) as never,
          description: (json(b.description) ?? null) as never,
          icon_key: b.iconKey,
          status: b.status ?? 'active',
          default_unit_label_singular: json(b.unitLabelSingular) as never,
          default_unit_label_plural: json(b.unitLabelPlural) as never,
          capabilities: b.capabilities ?? [],
          sort_order: b.sortOrder ?? 0,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await platformAudit(tx, actor, { tenantId: null, action: 'platform.category_created', targetType: 'category', targetId: row.id, metadata: { code: b.code } });
      return ok({ id: row.id, code: b.code }, 201);
    }),
  );
}

export function updateCategory(deps: PlatformDeps, actor: Actor, id: string, b: z.infer<typeof CategoryPatch>): Promise<Outcome<unknown>> {
  return guarded(() =>
    deps.db.transaction().execute(async (tx) => {
      const before = await tx.selectFrom('business_categories').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
      if (!before) return rejected(404, 'CATEGORY_NOT_FOUND');
      const v: Record<string, unknown> = {};
      if (b.name !== undefined) v.name = json(b.name);
      if (b.description !== undefined) v.description = json(b.description);
      if (b.iconKey !== undefined) v.icon_key = b.iconKey;
      if (b.status !== undefined) v.status = b.status;
      if (b.unitLabelSingular !== undefined) v.default_unit_label_singular = json(b.unitLabelSingular);
      if (b.unitLabelPlural !== undefined) v.default_unit_label_plural = json(b.unitLabelPlural);
      if (b.capabilities !== undefined) v.capabilities = b.capabilities;
      if (b.sortOrder !== undefined) v.sort_order = b.sortOrder;
      if (!Object.keys(v).length) return rejected(422, 'VALIDATION_FAILED', { reason: 'no_changes' });
      await tx.updateTable('business_categories').set(v as never).where('id', '=', id).execute();
      const tenants = await tx.selectFrom('tenants').select(sql<number>`count(*)::int`.as('n')).where('category_id', '=', id).where('status', '!=', 'archived').executeTakeFirstOrThrow();
      await platformAudit(tx, actor, {
        tenantId: null,
        action: b.status === 'retired' && before.status !== 'retired' ? 'platform.category_retired' : 'platform.category_updated',
        targetType: 'category',
        targetId: id,
        ...(b.reason ? { reason: b.reason } : {}),
        metadata: { code: before.code, changed: Object.keys(v), statusFrom: before.status, statusTo: b.status ?? before.status, tenants: tenants.n },
      });
      return ok({ id, tenants: tenants.n });
    }),
  );
}

// ───────────────────────────── templates and attributes ─────────────────────────────

async function category(tx: Tx, id: string) {
  return tx.selectFrom('business_categories').select(['id', 'code']).where('id', '=', id).executeTakeFirst();
}

function serviceTemplateValues(b: Partial<z.infer<typeof ServiceTemplateBody>>) {
  const v: Record<string, unknown> = {};
  if (b.name !== undefined) v.name = json(b.name);
  if (b.description !== undefined) v.description = json(b.description);
  if (b.priceType !== undefined) v.price_type = b.priceType;
  if (b.defaultPriceMinor !== undefined) v.default_price_minor = b.defaultPriceMinor;
  if (b.defaultDurationMinutes !== undefined) v.default_duration_minutes = b.defaultDurationMinutes;
  if (b.loyaltyEligible !== undefined) v.loyalty_eligible = b.loyaltyEligible;
  if (b.loyaltyPoints !== undefined) v.loyalty_points = b.loyaltyPoints;
  if (b.sortOrder !== undefined) v.sort_order = b.sortOrder;
  return v;
}

export function createServiceTemplate(deps: PlatformDeps, actor: Actor, categoryId: string, b: z.infer<typeof ServiceTemplateBody>): Promise<Outcome<unknown>> {
  return guarded(() =>
    deps.db.transaction().execute(async (tx) => {
      const c = await category(tx, categoryId);
      if (!c) return rejected(404, 'CATEGORY_NOT_FOUND');
      const row = await tx
        .insertInto('category_service_templates')
        .values({ category_id: categoryId, ...serviceTemplateValues(b) } as never)
        .returning('id')
        .executeTakeFirstOrThrow();
      await platformAudit(tx, actor, { tenantId: null, action: 'platform.category_template_created', targetType: 'service_template', targetId: row.id, metadata: { category: c.code } });
      return ok({ id: row.id }, 201);
    }),
  );
}

export function updateServiceTemplate(deps: PlatformDeps, actor: Actor, categoryId: string, id: string, b: Partial<z.infer<typeof ServiceTemplateBody>>): Promise<Outcome<unknown>> {
  return guarded(() =>
    deps.db.transaction().execute(async (tx) => {
      const v = serviceTemplateValues(b);
      if (!Object.keys(v).length) return rejected(422, 'VALIDATION_FAILED', { reason: 'no_changes' });
      const r = await tx.updateTable('category_service_templates').set(v as never).where('id', '=', id).where('category_id', '=', categoryId).executeTakeFirst();
      if (Number(r.numUpdatedRows) !== 1) return rejected(404, 'TEMPLATE_NOT_FOUND');
      await platformAudit(tx, actor, { tenantId: null, action: 'platform.category_template_updated', targetType: 'service_template', targetId: id, metadata: { changed: Object.keys(v) } });
      return ok({ id });
    }),
  );
}

function loyaltyValues(b: Partial<LoyaltyTemplate>) {
  const map: [keyof LoyaltyTemplate, string, boolean][] = [
    ['code', 'code', false],
    ['isDefault', 'is_default', false],
    ['name', 'name', true],
    ['earningModel', 'earning_model', false],
    ['pointsPerVisit', 'points_per_visit', false],
    ['amountUnitMinor', 'amount_unit_minor', false],
    ['pointsPerAmountUnit', 'points_per_amount_unit', false],
    ['maxPointsPerVisit', 'max_points_per_visit', false],
    ['amountReviewThresholdMinor', 'amount_review_threshold_minor', false],
    ['requiredPoints', 'required_points', false],
    ['rewardType', 'reward_type', false],
    ['rewardName', 'reward_name', true],
    ['rewardServiceTemplateId', 'reward_service_template_id', false],
    ['rewardDiscountBp', 'reward_discount_bp', false],
    ['rewardAmountMinor', 'reward_amount_minor', false],
    ['rewardValidityDays', 'reward_validity_days', false],
    ['minMinutesBetweenVisits', 'min_minutes_between_visits', false],
    ['unitLabelSingular', 'unit_label_singular', true],
    ['unitLabelPlural', 'unit_label_plural', true],
    ['sortOrder', 'sort_order', false],
  ];
  const v: Record<string, unknown> = {};
  for (const [k, col, isJson] of map) if (b[k] !== undefined) v[col] = isJson ? json(b[k]) : b[k];
  return v;
}

/** Full-replace semantics for loyalty templates (the editor sends the whole form, like B-12). */
export function saveLoyaltyTemplate(deps: PlatformDeps, actor: Actor, categoryId: string, id: string | null, b: LoyaltyTemplate): Promise<Outcome<unknown>> {
  const problems = loyaltyProblems(b);
  if (problems.length) return Promise.resolve(rejected(422, 'TEMPLATE_INVALID', { errors: problems }));
  return guarded(() =>
    deps.db.transaction().execute(async (tx) => {
      const c = await category(tx, categoryId);
      if (!c) return rejected(404, 'CATEGORY_NOT_FOUND');
      if (b.rewardServiceTemplateId) {
        const s = await tx.selectFrom('category_service_templates').select('id').where('id', '=', b.rewardServiceTemplateId).where('category_id', '=', categoryId).executeTakeFirst();
        if (!s) return rejected(422, 'TEMPLATE_INVALID', { errors: [{ path: 'rewardServiceTemplateId', message: 'not a service template of this category' }] });
      }
      // Optional fields not sent are cleared, so a model or reward change leaves no stale columns.
      const nulls = { points_per_visit: null, amount_unit_minor: null, points_per_amount_unit: null, max_points_per_visit: null, amount_review_threshold_minor: null, reward_service_template_id: null, reward_discount_bp: null, reward_amount_minor: null, reward_validity_days: null, unit_label_singular: null, unit_label_plural: null };
      const values = { ...nulls, ...loyaltyValues(b) };
      if (b.isDefault) await tx.updateTable('category_loyalty_templates').set({ is_default: false }).where('category_id', '=', categoryId).where('is_default', '=', true).execute();
      let templateId = id;
      if (id) {
        const r = await tx.updateTable('category_loyalty_templates').set(values as never).where('id', '=', id).where('category_id', '=', categoryId).executeTakeFirst();
        if (Number(r.numUpdatedRows) !== 1) return rejected(404, 'TEMPLATE_NOT_FOUND');
      } else {
        templateId = (await tx.insertInto('category_loyalty_templates').values({ category_id: categoryId, ...values } as never).returning('id').executeTakeFirstOrThrow()).id;
      }
      await platformAudit(tx, actor, { tenantId: null, action: id ? 'platform.category_template_updated' : 'platform.category_template_created', targetType: 'loyalty_template', targetId: templateId!, metadata: { category: c.code, code: b.code } });
      return ok({ id: templateId }, id ? 200 : 201);
    }),
  );
}

export function createAttribute(deps: PlatformDeps, actor: Actor, categoryId: string, b: z.infer<typeof AttributeBody>): Promise<Outcome<unknown>> {
  return guarded(() =>
    deps.db.transaction().execute(async (tx) => {
      const c = await category(tx, categoryId);
      if (!c) return rejected(404, 'CATEGORY_NOT_FOUND');
      const row = await tx
        .insertInto('service_attribute_definitions')
        .values({
          category_id: categoryId,
          key: b.key,
          label: json(b.label) as never,
          help_text: (json(b.helpText) ?? null) as never,
          data_type: b.dataType,
          enum_options: (json(b.enumOptions) ?? null) as never,
          is_required: b.isRequired ?? false,
          status: b.status ?? 'active',
          sort_order: b.sortOrder ?? 0,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await platformAudit(tx, actor, { tenantId: null, action: 'platform.category_attribute_created', targetType: 'attribute', targetId: row.id, metadata: { category: c.code, key: b.key, dataType: b.dataType } });
      return ok({ id: row.id }, 201);
    }),
  );
}

/** The key and type never change (stored values depend on them); options can only be added or relabeled. */
export function updateAttribute(deps: PlatformDeps, actor: Actor, categoryId: string, id: string, b: z.infer<typeof AttributePatch>): Promise<Outcome<unknown>> {
  return guarded(() =>
    deps.db.transaction().execute(async (tx) => {
      const a = await tx.selectFrom('service_attribute_definitions').selectAll().where('id', '=', id).where('category_id', '=', categoryId).forUpdate().executeTakeFirst();
      if (!a) return rejected(404, 'ATTRIBUTE_NOT_FOUND');
      const v: Record<string, unknown> = {};
      if (b.label !== undefined) v.label = json(b.label);
      if (b.helpText !== undefined) v.help_text = json(b.helpText);
      if (b.isRequired !== undefined) v.is_required = b.isRequired;
      if (b.status !== undefined) v.status = b.status;
      if (b.sortOrder !== undefined) v.sort_order = b.sortOrder;
      if (b.enumOptions !== undefined) {
        if (a.data_type !== 'enum') return rejected(422, 'TEMPLATE_INVALID', { errors: [{ path: 'enumOptions', message: 'enum attributes only' }] });
        const kept = new Set(b.enumOptions.map((o) => o.value));
        const removed = (a.enum_options ?? []).filter((o) => !kept.has(o.value)).map((o) => o.value);
        if (removed.length) return rejected(422, 'TEMPLATE_INVALID', { errors: [{ path: 'enumOptions', message: `options cannot be removed: ${removed.join(', ')}` }] });
        v.enum_options = json(b.enumOptions);
      }
      if (!Object.keys(v).length) return rejected(422, 'VALIDATION_FAILED', { reason: 'no_changes' });
      await tx.updateTable('service_attribute_definitions').set(v as never).where('id', '=', id).execute();
      await platformAudit(tx, actor, { tenantId: null, action: b.status === 'retired' && a.status !== 'retired' ? 'platform.category_attribute_retired' : 'platform.category_attribute_updated', targetType: 'attribute', targetId: id, metadata: { key: a.key, changed: Object.keys(v) } });
      return ok({ id });
    }),
  );
}
