import { sql, type Kysely, type Selectable } from 'kysely';
import { formatReward, ok, percentToBp, pickLocalized, rejected, type AppLocale, type Outcome, type ProgramRulesInput } from '@lp/contracts';
import { recordAudit } from '../../core/audit/audit.js';
import type { Database, LoyaltyProgramVersionsTable } from '../../core/db/schema.js';
import { withTenantTx } from '../../core/db/tenant-tx.js';
import { idempotent } from '../../core/idempotency/idempotency.js';
import { uuidv7 } from '../../core/ids.js';
import { effectiveEntitlements, type TenantContext } from '../../core/tenancy/index.js';
import { pointsForVisit, suggestEligibleAmount, type ServicePrice, type VersionRules } from './engine.js';
import { rulesFromRow, type Tx } from './store.js';
import { walletTenantChanged } from '../../core/events/wallet-signals.js';

/**
 * Program rules (plan §11.12 T6, §19.6). Every change inserts version n+1; active cycles keep their
 * own version until they complete. The earning model must be in the plan's `earning_models`, and
 * per_amount additionally needs the platform flag `loyalty.per_amount.enabled` (DEC-25, §28 P6).
 */
export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

const ctxOf = (t: TenantContext, userId: string) => ({ tenantId: t.tenantId, userId, actorType: 'user' as const });

/** The tenant's one program (§9.7, MVP). Tenants created before P6 get their draft lazily. */
export async function ensureProgram(tx: Tx, tenantId: string, lock = false) {
  await tx.insertInto('loyalty_programs').values({ id: uuidv7(), tenant_id: tenantId }).onConflict((oc) => oc.column('tenant_id').doNothing()).execute();
  const q = tx.selectFrom('loyalty_programs').selectAll().where('tenant_id', '=', tenantId);
  return (lock ? q.forUpdate() : q).executeTakeFirstOrThrow();
}

export function versionView(v: Selectable<LoyaltyProgramVersionsTable>, services: { service_id: string; points: number | null }[], locale: AppLocale, currency: string) {
  const reward =
    v.reward_type === 'free_service'
      ? { type: v.reward_type, serviceId: v.reward_service_id, name: v.reward_name, description: v.reward_description }
      : v.reward_type === 'discount_percent'
        ? { type: v.reward_type, percent: (v.reward_discount_bp ?? 0) / 100, name: v.reward_name, description: v.reward_description }
        : v.reward_type === 'discount_amount'
          ? { type: v.reward_type, amountMinor: Number(v.reward_amount_minor), name: v.reward_name, description: v.reward_description }
          : { type: v.reward_type, name: v.reward_name, description: v.reward_description };
  return {
    id: v.id,
    versionNo: v.version_no,
    createdAt: v.created_at,
    sourceTemplateId: v.source_template_id,
    earningModel: v.earning_model,
    pointsPerVisit: v.points_per_visit,
    amountUnitMinor: v.amount_unit_minor === null ? null : Number(v.amount_unit_minor),
    pointsPerAmountUnit: v.points_per_amount_unit,
    maxPointsPerVisit: v.max_points_per_visit,
    amountReviewThresholdMinor: v.amount_review_threshold_minor === null ? null : Number(v.amount_review_threshold_minor),
    requiredPoints: v.required_points,
    unitLabelSingular: v.unit_label_singular,
    unitLabelPlural: v.unit_label_plural,
    allServicesEligible: v.all_services_eligible,
    eligibleServices: services.map((s) => ({ serviceId: s.service_id, points: s.points })),
    reward,
    rewardText: formatReward({ type: v.reward_type, name: v.reward_name, discountBp: v.reward_discount_bp, amountMinor: v.reward_amount_minor === null ? null : Number(v.reward_amount_minor) }, locale, currency),
    rewardValidityDays: v.reward_validity_days,
    minMinutesBetweenVisits: v.min_minutes_between_visits,
  };
}
export type VersionView = ReturnType<typeof versionView>;

async function currency(tx: Tx, tenantId: string): Promise<string> {
  return (await tx.selectFrom('tenants').select('currency').where('id', '=', tenantId).executeTakeFirstOrThrow()).currency;
}

async function versionWithServices(tx: Tx, tenantId: string, id: string) {
  const v = await tx.selectFrom('loyalty_program_versions').selectAll().where('tenant_id', '=', tenantId).where('id', '=', id).executeTakeFirstOrThrow();
  const services = await tx.selectFrom('loyalty_program_version_services').select(['service_id', 'points']).where('tenant_id', '=', tenantId).where('program_version_id', '=', id).execute();
  return { v, services };
}

/** GET /t/{slug}/loyalty/program. */
export function getProgram(db: Kysely<Database>, t: TenantContext, userId: string, locale: AppLocale) {
  return withTenantTx(db, ctxOf(t, userId), async (tx) => {
    const p = await ensureProgram(tx, t.tenantId);
    const cur = await currency(tx, t.tenantId);
    const version = p.current_version_id ? await versionWithServices(tx, t.tenantId, p.current_version_id) : null;
    return ok({
      id: p.id,
      status: p.status,
      activatedAt: p.activated_at,
      pausedAt: p.paused_at,
      version: version ? versionView(version.v, version.services, locale, cur) : null,
    });
  });
}

/** GET /t/{slug}/loyalty/program/versions. */
export function listVersions(db: Kysely<Database>, t: TenantContext, userId: string, locale: AppLocale) {
  return withTenantTx(db, ctxOf(t, userId), async (tx) => {
    const p = await ensureProgram(tx, t.tenantId);
    const cur = await currency(tx, t.tenantId);
    const rows = await tx.selectFrom('loyalty_program_versions').selectAll().where('tenant_id', '=', t.tenantId).where('program_id', '=', p.id).orderBy('version_no', 'desc').execute();
    const services = rows.length
      ? await tx.selectFrom('loyalty_program_version_services').select(['program_version_id', 'service_id', 'points']).where('tenant_id', '=', t.tenantId).where('program_version_id', 'in', rows.map((r) => r.id)).execute()
      : [];
    return ok({ items: rows.map((r) => versionView(r, services.filter((s) => s.program_version_id === r.id), locale, cur)), currentVersionId: p.current_version_id });
  });
}

async function perAmountEnabled(tx: Tx): Promise<boolean> {
  const row = await tx.selectFrom('platform_settings').select('value').where('key', '=', 'loyalty.per_amount.enabled').executeTakeFirst();
  return row?.value === true;
}

/** Models this tenant may choose now: plan entitlement ∩ platform flag for per_amount. */
export async function allowedModels(tx: Tx, tenantId: string, now: Date): Promise<string[]> {
  const e = await effectiveEntitlements(tx, tenantId, now);
  const models = Array.isArray(e.values.earning_models) ? (e.values.earning_models as string[]) : [];
  const flag = await perAmountEnabled(tx);
  return models.filter((m) => m !== 'per_amount' || flag);
}

/**
 * GET /t/{slug}/loyalty/templates: the category's loyalty templates, localized, with a prefilled
 * `rules` object the form can submit as is (the reward service resolves to the tenant's service
 * created from the template's service, when there is one).
 */
export function listTemplates(db: Kysely<Database>, t: TenantContext, userId: string, locale: AppLocale) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    const [tenant, templates, allowed, services] = await Promise.all([
      tx.selectFrom('tenants as t').innerJoin('business_categories as c', 'c.id', 't.category_id').select(['t.category_id', 'c.default_unit_label_singular', 'c.default_unit_label_plural']).where('t.id', '=', t.tenantId).executeTakeFirstOrThrow(),
      tx.selectFrom('category_loyalty_templates').selectAll().where('category_id', '=', t.categoryId).orderBy('sort_order').execute(),
      allowedModels(tx, t.tenantId, now),
      tx.selectFrom('services').select(['id', 'source_template_id']).where('tenant_id', '=', t.tenantId).where('status', '=', 'active').execute(),
    ]);
    const svcTemplates = await tx.selectFrom('category_service_templates').select(['id', 'loyalty_points', 'loyalty_eligible']).where('category_id', '=', tenant.category_id).execute();
    const items = templates.map((l) => {
      const rewardService = l.reward_service_template_id ? services.find((s) => s.source_template_id === l.reward_service_template_id) : undefined;
      const rewardName = pickLocalized(l.reward_name, locale) ?? '';
      const reward =
        l.reward_type === 'free_service'
          ? { type: 'free_service' as const, serviceId: rewardService?.id ?? null, name: rewardName }
          : l.reward_type === 'discount_percent'
            ? { type: 'discount_percent' as const, percent: (l.reward_discount_bp ?? 0) / 100, name: rewardName }
            : l.reward_type === 'discount_amount'
              ? { type: 'discount_amount' as const, amountMinor: Number(l.reward_amount_minor), name: rewardName }
              : { type: 'custom' as const, name: rewardName };
      const perService = l.earning_model === 'per_service';
      const eligibleServices = perService
        ? services
            .map((s) => ({ s, tpl: svcTemplates.find((x) => x.id === s.source_template_id) }))
            .filter((x) => x.tpl?.loyalty_eligible !== false)
            .map((x) => ({ serviceId: x.s.id, points: x.tpl?.loyalty_points ?? 1 }))
        : [];
      return {
        id: l.id,
        code: l.code,
        isDefault: l.is_default,
        name: pickLocalized(l.name, locale),
        earningModel: l.earning_model,
        availableInPlan: allowed.includes(l.earning_model),
        rewardText: formatReward({ type: l.reward_type, name: rewardName, discountBp: l.reward_discount_bp, amountMinor: l.reward_amount_minor === null ? null : Number(l.reward_amount_minor) }, locale),
        rules: {
          earningModel: l.earning_model,
          ...(l.earning_model === 'per_visit' ? { pointsPerVisit: l.points_per_visit } : {}),
          ...(l.earning_model === 'per_amount'
            ? { amountUnitMinor: Number(l.amount_unit_minor), pointsPerAmountUnit: l.points_per_amount_unit, maxPointsPerVisit: l.max_points_per_visit, ...(l.amount_review_threshold_minor ? { amountReviewThresholdMinor: Number(l.amount_review_threshold_minor) } : {}) }
            : {}),
          ...(perService && l.max_points_per_visit ? { maxPointsPerVisit: l.max_points_per_visit } : {}),
          requiredPoints: l.required_points,
          unitLabelSingular: pickLocalized(l.unit_label_singular ?? tenant.default_unit_label_singular, locale),
          unitLabelPlural: pickLocalized(l.unit_label_plural ?? tenant.default_unit_label_plural, locale),
          allServicesEligible: !perService,
          eligibleServices,
          reward,
          rewardValidityDays: l.reward_validity_days,
          minMinutesBetweenVisits: l.min_minutes_between_visits,
          sourceTemplateId: l.id,
        },
      };
    });
    return ok({ items, allowedModels: allowed });
  });
}

/** Validation shared by PUT and preview: entitlement, flag, services and reward service (§11.4). */
async function checkRules(tx: Tx, tenantId: string, r: ProgramRulesInput, now: Date): Promise<Outcome<never> | null> {
  if (!(await allowedModels(tx, tenantId, now)).includes(r.earningModel)) {
    return rejected(402, 'EARNING_MODEL_NOT_IN_PLAN', { earningModel: r.earningModel });
  }
  if (!r.allServicesEligible && r.eligibleServices.length === 0) return rejected(422, 'NO_ELIGIBLE_SERVICES');
  const ids = r.eligibleServices.map((s) => s.serviceId);
  if (ids.length) {
    const found = await tx.selectFrom('services').select('id').where('tenant_id', '=', tenantId).where('status', '=', 'active').where('id', 'in', ids).execute();
    if (found.length !== ids.length) return rejected(422, 'SERVICE_INVALID', { field: 'eligibleServices' });
  }
  if (r.reward.type === 'free_service') {
    const s = await tx.selectFrom('services').select('id').where('tenant_id', '=', tenantId).where('status', '=', 'active').where('id', '=', r.reward.serviceId).executeTakeFirst();
    if (!s) return rejected(422, 'REWARD_SERVICE_INVALID');
  }
  return null;
}

function versionRow(r: ProgramRulesInput, ids: { id: string; tenantId: string; programId: string; versionNo: number; membershipId: string }) {
  const reward = r.reward;
  return {
    id: ids.id,
    tenant_id: ids.tenantId,
    program_id: ids.programId,
    version_no: ids.versionNo,
    source_template_id: r.sourceTemplateId ?? null,
    earning_model: r.earningModel,
    points_per_visit: r.earningModel === 'per_visit' ? r.pointsPerVisit : null,
    amount_unit_minor: r.earningModel === 'per_amount' ? r.amountUnitMinor : null,
    points_per_amount_unit: r.earningModel === 'per_amount' ? r.pointsPerAmountUnit : null,
    max_points_per_visit: r.earningModel === 'per_visit' ? null : (r.maxPointsPerVisit ?? null),
    amount_review_threshold_minor: r.earningModel === 'per_amount' ? (r.amountReviewThresholdMinor ?? null) : null,
    all_services_eligible: r.allServicesEligible,
    required_points: r.requiredPoints,
    unit_label_singular: r.unitLabelSingular,
    unit_label_plural: r.unitLabelPlural,
    reward_type: reward.type,
    reward_name: reward.name,
    reward_description: reward.description ?? null,
    reward_service_id: reward.type === 'free_service' ? reward.serviceId : null,
    reward_discount_bp: reward.type === 'discount_percent' ? percentToBp(reward.percent) : null,
    reward_amount_minor: reward.type === 'discount_amount' ? reward.amountMinor : null,
    reward_validity_days: r.rewardValidityDays,
    min_minutes_between_visits: r.minMinutesBetweenVisits,
    created_by_membership_id: ids.membershipId,
  };
}

/** Rules → engine rules without touching the database (preview). */
export function rulesFromInput(r: ProgramRulesInput): VersionRules {
  const row = versionRow(r, { id: 'preview', tenantId: '', programId: '', versionNo: 1, membershipId: '' });
  return rulesFromRow(
    { ...row, created_at: new Date(), min_minutes_between_visits: row.min_minutes_between_visits, all_services_eligible: row.all_services_eligible } as unknown as Selectable<LoyaltyProgramVersionsTable>,
    r.eligibleServices.map((s) => ({ service_id: s.serviceId, points: s.points ?? null })),
  );
}

/** PUT /t/{slug}/loyalty/program (loyalty:manage · operate). L0 (optional key) → L1b program FOR UPDATE. */
export async function updateProgram(db: Kysely<Database>, t: TenantContext, userId: string, rules: ProgramRulesInput, key: string | undefined, locale: AppLocale, meta: RequestMeta) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    const run = async (): Promise<Outcome<unknown>> => {
      const program = await ensureProgram(tx, t.tenantId, true);
      const problem = await checkRules(tx, t.tenantId, rules, now);
      if (problem) return problem;
      const last = await tx.selectFrom('loyalty_program_versions').select(sql<number>`coalesce(max(version_no), 0)::int`.as('n')).where('tenant_id', '=', t.tenantId).where('program_id', '=', program.id).executeTakeFirstOrThrow();
      const id = uuidv7();
      await tx.insertInto('loyalty_program_versions').values(versionRow(rules, { id, tenantId: t.tenantId, programId: program.id, versionNo: last.n + 1, membershipId: t.membershipId })).execute();
      if (rules.eligibleServices.length) {
        await tx
          .insertInto('loyalty_program_version_services')
          .values(rules.eligibleServices.map((s) => ({ tenant_id: t.tenantId, program_version_id: id, service_id: s.serviceId, points: rules.earningModel === 'per_service' ? s.points! : null })))
          .execute();
      }
      await tx.updateTable('loyalty_programs').set({ current_version_id: id }).where('tenant_id', '=', t.tenantId).where('id', '=', program.id).execute();
      const keep = await tx
        .selectFrom('loyalty_cycles')
        .select(sql<number>`count(*)::int`.as('n'))
        .where('tenant_id', '=', t.tenantId)
        .where('program_id', '=', program.id)
        .where('status', '=', 'active')
        .executeTakeFirstOrThrow();
      await recordAudit(tx, {
        tenantId: t.tenantId,
        actorType: 'user',
        actorUserId: userId,
        actorMembershipId: t.membershipId,
        action: 'loyalty.program_changed',
        targetType: 'loyalty_program',
        targetId: program.id,
        metadata: { fromVersionId: program.current_version_id, toVersionId: id, versionNo: last.n + 1, earningModel: rules.earningModel, rules },
        ...meta,
      });
      await walletTenantChanged(tx, t.tenantId); // labels and reward text
      const v = await versionWithServices(tx, t.tenantId, id);
      return ok({ version: versionView(v.v, v.services, locale, await currency(tx, t.tenantId)), activeCyclesKeepPreviousRules: keep.n });
    };
    return key ? idempotent(tx, { tenantId: t.tenantId, key, membershipId: t.membershipId, endpoint: 'PUT /t/{slug}/loyalty/program', request: rules }, run) : run();
  });
}

/**
 * POST /t/{slug}/loyalty/program/preview: example outcomes without writing (§11.12). The sample visit
 * defaults to every eligible service once (or the first service) and, for per_amount, 45 units.
 */
export function previewProgram(db: Kysely<Database>, t: TenantContext, userId: string, rules: ProgramRulesInput, sample: { serviceIds?: string[] | undefined; eligibleAmountMinor?: number | undefined }, locale: AppLocale) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now) => {
    const problem = await checkRules(tx, t.tenantId, rules, now);
    if (problem && problem.kind === 'rejected' && problem.code !== 'EARNING_MODEL_NOT_IN_PLAN') return problem;
    const v = rulesFromInput(rules);
    const services = await tx.selectFrom('services').select(['id', 'price_type', 'price_minor']).where('tenant_id', '=', t.tenantId).where('status', '=', 'active').orderBy('display_order').execute();
    const pick = sample.serviceIds?.length ? sample.serviceIds : rules.allServicesEligible ? services.slice(0, 1).map((s) => s.id) : rules.eligibleServices.slice(0, 1).map((s) => s.serviceId);
    const lines = pick.map((serviceId) => ({ serviceId, quantity: 1 }));
    const prices = new Map<string, ServicePrice>(services.map((s) => [s.id, { id: s.id, priceType: s.price_type, priceMinor: s.price_minor === null ? null : Number(s.price_minor) }]));
    const amount = rules.earningModel === 'per_amount' ? (sample.eligibleAmountMinor ?? suggestEligibleAmount(lines, prices, v) ?? rules.amountUnitMinor * 45) : null;
    const r = pointsForVisit(true, v, { lines, eligibleAmountMinor: amount });
    const points = 'error' in r ? 0 : r.points;
    const cur = await currency(tx, t.tenantId);
    const rewardText = formatReward(
      { type: rules.reward.type, name: rules.reward.name, discountBp: rules.reward.type === 'discount_percent' ? percentToBp(rules.reward.percent) : null, amountMinor: rules.reward.type === 'discount_amount' ? rules.reward.amountMinor : null },
      locale,
      cur,
    );
    return ok({
      sample: { serviceIds: pick, eligibleAmountMinor: amount },
      pointsForSample: points,
      capped: 'error' in r ? false : r.capped,
      visitsToReward: points > 0 ? Math.ceil(rules.requiredPoints / points) : null,
      rewardText,
      earningModelAvailable: problem === null,
      cardPreview: { requiredPoints: rules.requiredPoints, unitLabelSingular: rules.unitLabelSingular, unitLabelPlural: rules.unitLabelPlural, rewardText },
    });
  });
}

/** POST …/activate and …/pause (loyalty:manage · operate), L1b. */
export async function setProgramStatus(db: Kysely<Database>, t: TenantContext, userId: string, to: 'active' | 'paused', meta: RequestMeta, opts: { finishOnboarding?: boolean } = {}) {
  return withTenantTx(db, ctxOf(t, userId), async (tx, now): Promise<Outcome<unknown>> => {
    const p = await ensureProgram(tx, t.tenantId, true);
    if (!p.current_version_id) return rejected(422, 'PROGRAM_INCOMPLETE');
    if (to === 'active' && !(await allowedModels(tx, t.tenantId, now)).includes((await tx.selectFrom('loyalty_program_versions').select('earning_model').where('tenant_id', '=', t.tenantId).where('id', '=', p.current_version_id).executeTakeFirstOrThrow()).earning_model)) {
      return rejected(402, 'EARNING_MODEL_NOT_IN_PLAN');
    }
    if (p.status !== to) {
      await tx
        .updateTable('loyalty_programs')
        .set(to === 'active' ? { status: 'active', paused_at: null, activated_at: p.activated_at ?? now } : { status: 'paused', paused_at: now })
        .where('tenant_id', '=', t.tenantId)
        .where('id', '=', p.id)
        .execute();
      await recordAudit(tx, {
        tenantId: t.tenantId,
        actorType: 'user',
        actorUserId: userId,
        actorMembershipId: t.membershipId,
        action: to === 'active' ? 'loyalty.program_activated' : 'loyalty.program_paused',
        targetType: 'loyalty_program',
        targetId: p.id,
        metadata: { from: p.status },
        ...meta,
      });
      await walletTenantChanged(tx, t.tenantId);
    }
    if (opts.finishOnboarding) await tx.updateTable('tenants').set({ onboarding_step: 'done' }).where('id', '=', t.tenantId).execute();
    return ok({ status: to });
  });
}
