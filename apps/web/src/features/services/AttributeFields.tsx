import { Field, Input, Select } from '@lp/ui';
import { useTranslation } from 'react-i18next';
import type { AttributeDefinition, AttributeValue } from '../../lib/types.js';

/**
 * Category attribute fields (plan §13.9, `AttributeFields`). Driven only by the definitions' data
 * types — no category is named here. Form state is a string per key; booleans use a three-way select
 * so "not set" stays possible.
 */
export type AttributeInputs = Record<string, string>;

export function toInputs(defs: AttributeDefinition[], values: Record<string, AttributeValue | null> = {}): AttributeInputs {
  return Object.fromEntries(defs.map((d) => [d.key, values[d.key] === null || values[d.key] === undefined ? '' : String(values[d.key])]));
}

/**
 * Form strings → API values. Empty → null (clears the value on update). Returns the key of the first
 * invalid number, so the form can point at it before the server does.
 */
export function toPayload(defs: AttributeDefinition[], inputs: AttributeInputs): { values: Record<string, AttributeValue | null>; invalid: string | null } {
  const values: Record<string, AttributeValue | null> = {};
  for (const d of defs) {
    const raw = (inputs[d.key] ?? '').trim();
    if (raw === '') {
      values[d.key] = null;
      continue;
    }
    if (d.dataType === 'integer') {
      if (!/^-?\d+$/.test(raw)) return { values, invalid: d.key };
      values[d.key] = Number(raw);
    } else if (d.dataType === 'decimal') {
      const v = raw.replace(',', '.');
      if (!/^-?\d{1,11}(\.\d{1,3})?$/.test(v)) return { values, invalid: d.key };
      values[d.key] = v;
    } else if (d.dataType === 'boolean') {
      values[d.key] = raw === 'true';
    } else {
      values[d.key] = raw;
    }
  }
  return { values, invalid: null };
}

/** Drops nulls (creation sends only the values that are set). */
export const setValues = (v: Record<string, AttributeValue | null>) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null)) as Record<string, AttributeValue>;

export function AttributeFields({
  idPrefix,
  defs,
  inputs,
  onChange,
  errorKey,
}: {
  idPrefix: string;
  defs: AttributeDefinition[];
  inputs: AttributeInputs;
  onChange: (key: string, value: string) => void;
  errorKey?: string | null | undefined;
}) {
  const { t } = useTranslation();
  if (defs.length === 0) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {defs.map((d) => {
        const id = `${idPrefix}-attr-${d.key}`;
        const label = `${d.label ?? d.key}${d.isRequired ? ' *' : ''}`;
        const value = inputs[d.key] ?? '';
        const error = errorKey === d.key ? t('services.attributeInvalid') : undefined;
        return (
          <Field key={d.key} id={id} label={label} error={error}>
            {d.dataType === 'enum' ? (
              <Select id={id} value={value} onChange={(e) => onChange(d.key, e.target.value)}>
                <option value="">{t('services.notSet')}</option>
                {d.enumOptions?.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label ?? o.value}
                  </option>
                ))}
              </Select>
            ) : d.dataType === 'boolean' ? (
              <Select id={id} value={value} onChange={(e) => onChange(d.key, e.target.value)}>
                <option value="">{t('services.notSet')}</option>
                <option value="true">{t('common.yes')}</option>
                <option value="false">{t('common.no')}</option>
              </Select>
            ) : (
              <Input
                id={id}
                value={value}
                invalid={!!error}
                inputMode={d.dataType === 'text' ? undefined : d.dataType === 'integer' ? 'numeric' : 'decimal'}
                dir={d.dataType === 'text' ? undefined : 'ltr'}
                maxLength={200}
                onChange={(e) => onChange(d.key, e.target.value)}
              />
            )}
          </Field>
        );
      })}
    </div>
  );
}
