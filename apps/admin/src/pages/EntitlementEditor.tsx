import { Checkbox, Input, Select, TableWrap } from '@lp/ui';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';

/** Entitlement grid (A-05 overrides, A-06 plans) for the registry keys of plan §15.8. */
export const LIMITS = ['customers_limit', 'seats_limit', 'branches_limit', 'services_limit'] as const;
export const FLAGS = ['custom_branding', 'apple_wallet', 'google_wallet', 'analytics_advanced', 'notifications', 'export'] as const;
export const MODELS = ['per_visit', 'per_service', 'per_amount'] as const;
export const ALL_KEYS = [...LIMITS, 'earning_models', ...FLAGS] as const;
export type Ents = Record<string, unknown>;

/**
 * `partial` (overrides): each key has an "override" switch; unset keys inherit the plan.
 * Otherwise every key is required (a plan defines all of them).
 */
export function EntitlementEditor({ value, onChange, partial = false, inherited = {}, errors = {} }: { value: Ents; onChange: (v: Ents) => void; partial?: boolean; inherited?: Ents; errors?: Record<string, string> }) {
  const { t } = useTranslation();
  const set = (k: string, v: unknown) => onChange({ ...value, [k]: v });
  const unset = (k: string) => {
    const next = { ...value };
    delete next[k];
    onChange(next);
  };
  const row = (k: string, editor: ReactNode) => {
    const on = k in value;
    return (
      <tr key={k} className="align-top">
        <th scope="row" className="py-2 pe-4 text-start font-medium">
          {t(`ent.${k}`)}
          {errors[k] ? <span className="block text-xs text-danger-600">{errors[k]}</span> : null}
        </th>
        {partial ? (
          <td className="py-2 pe-4 text-sm text-neutral-500">{display(t, k, inherited[k])}</td>
        ) : null}
        {partial ? (
          <td className="py-2 pe-4">
            <Checkbox label={t('ent.override')} checked={on} onChange={(e) => (e.target.checked ? set(k, inherited[k] ?? defaultFor(k)) : unset(k))} />
          </td>
        ) : null}
        <td className="py-2">{!partial || on ? editor : null}</td>
      </tr>
    );
  };
  return (
    <TableWrap>
      <table className="w-full min-w-[28rem] text-sm">
      {partial ? (
        <thead className="text-neutral-500">
          <tr>
            <th className="py-1 text-start font-medium">{t('ent.key')}</th>
            <th className="py-1 text-start font-medium">{t('ent.plan')}</th>
            <th className="py-1" />
            <th className="py-1 text-start font-medium">{t('ent.value')}</th>
          </tr>
        </thead>
      ) : null}
      <tbody>
        {LIMITS.map((k) =>
          row(
            k,
            <span className="flex items-center gap-3">
              <Input className="w-32" type="number" min={0} dir="ltr" value={value[k] === null || value[k] === undefined ? '' : String(value[k])} disabled={value[k] === null} onChange={(e) => set(k, e.target.value === '' ? 0 : Math.max(0, Math.floor(Number(e.target.value))))} aria-label={t(`ent.${k}`)} />
              <Checkbox label={t('ent.unlimited')} checked={value[k] === null} onChange={(e) => set(k, e.target.checked ? null : 0)} />
            </span>,
          ),
        )}
        {row(
          'earning_models',
          <span className="flex flex-wrap gap-3">
            {MODELS.map((m) => {
              const list = Array.isArray(value.earning_models) ? (value.earning_models as string[]) : [];
              return <Checkbox key={m} label={t(`models.${m}`)} checked={list.includes(m)} onChange={(e) => set('earning_models', e.target.checked ? MODELS.filter((x) => x === m || list.includes(x)) : list.filter((x) => x !== m))} />;
            })}
          </span>,
        )}
        {FLAGS.map((k) =>
          row(
            k,
            <Select className="w-32" value={value[k] === true ? 'yes' : 'no'} onChange={(e) => set(k, e.target.value === 'yes')} aria-label={t(`ent.${k}`)}>
              <option value="yes">{t('common.yes')}</option>
              <option value="no">{t('common.no')}</option>
            </Select>,
          ),
        )}
      </tbody>
    </table>
    </TableWrap>
  );
}

const defaultFor = (k: string): unknown => ((LIMITS as readonly string[]).includes(k) ? 0 : k === 'earning_models' ? ['per_visit'] : false);

export function display(t: TFunction, k: string, v: unknown): string {
  if (v === undefined) return '—';
  if (v === null) return t('ent.unlimited');
  if (Array.isArray(v)) return v.map((m) => t(`models.${String(m)}`)).join(', ');
  if (typeof v === 'boolean') return v ? t('common.yes') : t('common.no');
  return String(v);
}

/** Maps 422 ENTITLEMENT_INVALID issues to per-key messages. */
export function entitlementErrors(body: Record<string, unknown> | undefined): Record<string, string> {
  const issues = (body?.issues as { path: string; message: string }[] | undefined) ?? [];
  const out: Record<string, string> = {};
  for (const i of issues) out[i.path.split('.')[0] || '_'] = i.message;
  return out;
}
