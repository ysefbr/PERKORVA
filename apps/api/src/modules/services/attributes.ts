import type { Transaction } from 'kysely';
import { pickLocalized, rejected, type AppLocale, type Outcome } from '@lp/contracts';
import type { Database, Localized } from '../../core/db/schema.js';
import { effectiveCapabilities } from '../../core/tenancy/index.js';

/**
 * Category service attributes (plan §13.9). Definitions are data; this file only knows data types.
 * A definition is ACTIVE for a tenant when it belongs to the tenant's current category, its status is
 * active and the tenant has the `service_attributes` capability. Values of other definitions are kept
 * but hidden and read-only (DEC-26, §14.6).
 */
export interface AttributeDefinition {
  id: string;
  categoryId: string;
  key: string;
  label: Localized;
  dataType: 'text' | 'integer' | 'decimal' | 'boolean' | 'enum';
  enumOptions: { value: string; label: Localized }[] | null;
  isRequired: boolean;
}

export type AttributeValue = string | number | boolean;

export interface ValueColumns {
  value_text: string | null;
  value_integer: number | null;
  value_decimal: string | null;
  value_boolean: boolean | null;
}

const DECIMAL = /^-?\d{1,11}(\.\d{1,3})?$/;

const toDefinition = (r: {
  id: string;
  category_id: string;
  key: string;
  label: Localized;
  data_type: AttributeDefinition['dataType'];
  enum_options: AttributeDefinition['enumOptions'];
  is_required: boolean;
}): AttributeDefinition => ({
  id: r.id,
  categoryId: r.category_id,
  key: r.key,
  label: r.label,
  dataType: r.data_type,
  enumOptions: r.enum_options,
  isRequired: r.is_required,
});

/** Definitions active for `categoryId` from this tenant's point of view (capability included). */
export async function activeDefinitions(tx: Transaction<Database>, tenantId: string, categoryId: string): Promise<AttributeDefinition[]> {
  const caps = await effectiveCapabilities(tx, tenantId, categoryId);
  if (!caps.includes('service_attributes')) return [];
  const rows = await tx
    .selectFrom('service_attribute_definitions')
    .select(['id', 'category_id', 'key', 'label', 'data_type', 'enum_options', 'is_required'])
    .where('category_id', '=', categoryId)
    .where('status', '=', 'active')
    .orderBy('sort_order')
    .execute();
  return rows.map(toDefinition);
}

/** All definitions referenced by this tenant's stored values (active or hidden). */
export async function referencedDefinitions(tx: Transaction<Database>, tenantId: string): Promise<Map<string, AttributeDefinition>> {
  const rows = await tx
    .selectFrom('service_attribute_definitions as d')
    .select(['d.id', 'd.category_id', 'd.key', 'd.label', 'd.data_type', 'd.enum_options', 'd.is_required'])
    .where('d.id', 'in', (qb) => qb.selectFrom('service_attribute_values').select('definition_id').where('tenant_id', '=', tenantId))
    .execute();
  return new Map(rows.map((r) => [r.id, toDefinition(r)]));
}

/** Typed validation (§13.9) → the single populated column, or 422 ATTRIBUTE_INVALID {key, reason}. */
export function toColumns(def: AttributeDefinition, raw: AttributeValue): ValueColumns | Outcome<never> {
  const none: ValueColumns = { value_text: null, value_integer: null, value_decimal: null, value_boolean: null };
  const invalid = (reason: string) => rejected(422, 'ATTRIBUTE_INVALID', { key: def.key, reason });
  switch (def.dataType) {
    case 'text':
      if (typeof raw !== 'string' || raw.trim().length === 0 || raw.length > 200) return invalid('text');
      return { ...none, value_text: raw.trim() };
    case 'enum':
      if (typeof raw !== 'string' || !def.enumOptions?.some((o) => o.value === raw)) return invalid('enum');
      return { ...none, value_text: raw };
    case 'integer':
      if (typeof raw !== 'number' || !Number.isSafeInteger(raw)) return invalid('integer');
      return { ...none, value_integer: raw };
    case 'decimal': {
      const text = typeof raw === 'number' ? String(raw) : raw;
      if (typeof text !== 'string' || !DECIMAL.test(text)) return invalid('decimal');
      return { ...none, value_decimal: text };
    }
    case 'boolean':
      if (typeof raw !== 'boolean') return invalid('boolean');
      return { ...none, value_boolean: raw };
  }
}

export function fromColumns(def: AttributeDefinition, row: ValueColumns | { value_integer: string | number | null }): AttributeValue | null {
  const r = row as { value_text: string | null; value_integer: string | number | null; value_decimal: string | null; value_boolean: boolean | null };
  switch (def.dataType) {
    case 'text':
    case 'enum':
      return r.value_text;
    case 'integer':
      return r.value_integer === null ? null : Number(r.value_integer);
    case 'decimal':
      return r.value_decimal;
    case 'boolean':
      return r.value_boolean;
  }
}

export const isRejection = (v: unknown): v is Outcome<never> =>
  typeof v === 'object' && v !== null && (v as { kind?: unknown }).kind === 'rejected';

export function describeDefinition(def: AttributeDefinition, locale: AppLocale) {
  return {
    id: def.id,
    key: def.key,
    label: pickLocalized(def.label, locale),
    dataType: def.dataType,
    enumOptions: def.enumOptions?.map((o) => ({ value: o.value, label: pickLocalized(o.label, locale) })) ?? null,
    isRequired: def.isRequired,
  };
}
