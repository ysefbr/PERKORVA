import type { Kysely } from 'kysely';
import { money, ok, pickLocalized, rejected, type AppLocale, type Outcome } from '@lp/contracts';
import type { Database } from '../../core/db/schema.js';

/**
 * Category catalog (plan §3.6, §19.4). Categories, templates and attribute definitions are global,
 * read-only data for lp_app; everything category-specific comes from these rows, never from code.
 */
export async function listCategories(db: Kysely<Database>, locale: AppLocale) {
  const rows = await db
    .selectFrom('business_categories')
    .select(['code', 'name', 'description', 'icon_key', 'capabilities', 'default_unit_label_singular', 'default_unit_label_plural'])
    .where('status', '=', 'active')
    .orderBy('sort_order')
    .orderBy('code')
    .execute();
  return {
    items: rows.map((c) => ({
      code: c.code,
      name: pickLocalized(c.name, locale),
      description: pickLocalized(c.description, locale),
      iconKey: c.icon_key,
      capabilities: c.capabilities,
      unitLabel: { singular: pickLocalized(c.default_unit_label_singular, locale), plural: pickLocalized(c.default_unit_label_plural, locale) },
    })),
  };
}

export async function categoryTemplates(db: Kysely<Database>, code: string, locale: AppLocale): Promise<Outcome<unknown>> {
  const category = await db
    .selectFrom('business_categories')
    .select(['id', 'default_unit_label_singular', 'default_unit_label_plural'])
    .where('code', '=', code)
    .where('status', '!=', 'retired')
    .executeTakeFirst();
  if (!category) return rejected(404, 'CATEGORY_NOT_FOUND');

  const [services, loyalty, attributes] = await Promise.all([
    db.selectFrom('category_service_templates').selectAll().where('category_id', '=', category.id).orderBy('sort_order').orderBy('created_at').orderBy('id').execute(),
    db.selectFrom('category_loyalty_templates').selectAll().where('category_id', '=', category.id).orderBy('sort_order').orderBy('created_at').orderBy('id').execute(),
    db
      .selectFrom('service_attribute_definitions')
      .selectAll()
      .where('category_id', '=', category.id)
      .where('status', '=', 'active')
      .orderBy('sort_order')
      .orderBy('created_at')
      .orderBy('id')
      .execute(),
  ]);

  return ok({
    services: services.map((s) => ({
      id: s.id,
      name: pickLocalized(s.name, locale),
      description: pickLocalized(s.description, locale),
      priceType: s.price_type,
      defaultPrice: money(s.default_price_minor),
      defaultDurationMinutes: s.default_duration_minutes,
      loyaltyEligible: s.loyalty_eligible,
      loyaltyPoints: s.loyalty_points,
    })),
    loyaltyTemplates: loyalty.map((l) => ({
      id: l.id,
      code: l.code,
      isDefault: l.is_default,
      name: pickLocalized(l.name, locale),
      earningModel: l.earning_model,
      pointsPerVisit: l.points_per_visit,
      amountUnit: money(l.amount_unit_minor),
      pointsPerAmountUnit: l.points_per_amount_unit,
      maxPointsPerVisit: l.max_points_per_visit,
      amountReviewThreshold: money(l.amount_review_threshold_minor),
      requiredPoints: l.required_points,
      reward: {
        type: l.reward_type,
        name: pickLocalized(l.reward_name, locale),
        serviceTemplateId: l.reward_service_template_id,
        discountBp: l.reward_discount_bp,
        amount: money(l.reward_amount_minor),
        validityDays: l.reward_validity_days,
      },
      minMinutesBetweenVisits: l.min_minutes_between_visits,
      unitLabel: {
        singular: pickLocalized(l.unit_label_singular ?? category.default_unit_label_singular, locale),
        plural: pickLocalized(l.unit_label_plural ?? category.default_unit_label_plural, locale),
      },
    })),
    serviceAttributes: attributes.map((a) => ({
      id: a.id,
      key: a.key,
      label: pickLocalized(a.label, locale),
      helpText: pickLocalized(a.help_text, locale),
      dataType: a.data_type,
      enumOptions: a.enum_options?.map((o) => ({ value: o.value, label: pickLocalized(o.label, locale) })) ?? null,
      isRequired: a.is_required,
    })),
  });
}
