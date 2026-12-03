import { Alert, Badge, Button, Card, Dialog, Select, Spinner } from '@lp/ui';
import { formatMillimes } from '@lp/contracts/money';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { api } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { formatDate } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can, useInvalidateTenant, useLoyaltyTemplates, useProgram, useServices } from '../../lib/queries.js';
import type { ProgramRules, ProgramVersion } from '../../lib/types.js';
import { RulesForm } from './RulesForm.js';

/** "1 point per visit · 10 visits → Free haircut" — plain words for any model (B-12 summary). */
export function describeRules(t: TFunction, locale: string, currency: string, v: ProgramVersion): string {
  const earn =
    v.earningModel === 'per_visit'
      ? t('loyalty.describe.per_visit', { points: v.pointsPerVisit, unit: v.pointsPerVisit === 1 ? v.unitLabelSingular : v.unitLabelPlural })
      : v.earningModel === 'per_service'
        ? t('loyalty.describe.per_service', { unit: v.unitLabelPlural })
        : t('loyalty.describe.per_amount', { points: v.pointsPerAmountUnit, unit: v.pointsPerAmountUnit === 1 ? v.unitLabelSingular : v.unitLabelPlural, amount: formatMillimes(v.amountUnitMinor ?? 0, locale, currency) });
  return `${earn} · ${t('loyalty.describe.threshold', { required: v.requiredPoints, unit: v.unitLabelPlural, reward: v.rewardText })}`;
}

function StatusSwitch({ status }: { status: 'draft' | 'active' | 'paused' }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const [confirm, setConfirm] = useState(false);
  const to = status === 'active' ? 'pause' : 'activate';
  const change = useMutation({
    mutationFn: () => api(`/t/${d.tenant.slug}/loyalty/program/${to}`, { method: 'POST' }),
    onSuccess: async () => {
      setConfirm(false);
      await invalidate();
    },
  });
  return (
    <>
      <Button variant={to === 'pause' ? 'secondary' : 'primary'} onClick={() => setConfirm(true)}>
        {t(`loyalty.status.${to}`)}
      </Button>
      {confirm ? (
        <Dialog title={t(`loyalty.status.${to}`)} onClose={() => setConfirm(false)}>
          <p>{t(`loyalty.status.${to}Body`)}</p>
          {change.isError ? <Alert tone="danger">{errorMessage(t, change.error)}</Alert> : null}
          <div className="flex gap-3">
            <Button disabled={change.isPending} onClick={() => change.mutate()}>
              {t('common.confirm')}
            </Button>
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

/** B-12 Loyalty program settings (`/t/:slug/loyalty`, loyalty:read; edit loyalty:manage). */
export function LoyaltySettings() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const program = useProgram(slug);
  const services = useServices(slug);
  const templates = useLoyaltyTemplates(slug);
  const manage = can(d, 'loyalty:manage');
  const [editing, setEditing] = useState(false);
  const [initial, setInitial] = useState<ProgramRules | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [saved, setSaved] = useState<{ versionNo: number; keep: number } | null>(null);
  const versions = useQuery({
    queryKey: ['t', slug, 'loyalty', 'versions', i18n.language],
    queryFn: () => api<{ items: ProgramVersion[] }>(`/t/${slug}/loyalty/program/versions?locale=${i18n.language}`),
  });

  if (program.isPending || services.isPending || templates.isPending) return <Spinner label={t('common.loading')} />;
  if (program.isError) return <Alert tone="danger">{errorMessage(t, program.error)}</Alert>;
  const p = program.data;
  const v = p.version;
  const active = services.data?.items.filter((s) => s.status === 'active') ?? [];
  const startEditing = (rules: ProgramRules | null) => {
    setInitial(rules);
    setFormKey((k) => k + 1);
    setSaved(null);
    setEditing(true);
  };

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('loyalty.title')}</h1>
      {saved ? <Alert tone="success">{t('loyalty.save.done', { version: saved.versionNo, count: saved.keep })}</Alert> : null}
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 font-semibold">
            {t('loyalty.current')} <Badge tone={p.status === 'active' ? 'success' : p.status === 'paused' ? 'warning' : 'neutral'}>{t(`loyalty.status.${p.status}`)}</Badge>
          </p>
          {manage ? (
            <div className="flex flex-wrap gap-2">
              {v && p.status !== 'draft' ? <StatusSwitch status={p.status} /> : null}
              {v && p.status === 'draft' ? <StatusSwitch status="draft" /> : null}
              {!editing ? <Button onClick={() => startEditing(v)}>{v ? t('loyalty.change') : t('loyalty.create')}</Button> : null}
            </div>
          ) : null}
        </div>
        {v ? (
          <>
            <p className="text-lg">{describeRules(t, i18n.language, d.tenant.currency, v)}</p>
            <p className="text-sm text-neutral-500">
              {t('loyalty.versionInfo', { version: v.versionNo, date: formatDate(v.createdAt, i18n.language) })}
              {v.rewardValidityDays ? ` · ${t('loyalty.validFor', { count: v.rewardValidityDays })}` : ''}
            </p>
          </>
        ) : (
          <p>{t('loyalty.none')}</p>
        )}
      </Card>

      {editing && manage ? (
        <Card className="flex flex-col gap-4">
          {templates.data?.items.length ? (
            <div className="flex flex-wrap items-center gap-3">
              <label htmlFor="tpl" className="text-sm font-medium">
                {t('loyalty.useTemplate', { category: d.category.name })}
              </label>
              <Select
                id="tpl"
                className="w-auto"
                value=""
                onChange={(e) => {
                  const tpl = templates.data.items.find((x) => x.id === e.target.value);
                  if (tpl) startEditing(tpl.rules);
                }}
              >
                <option value="">—</option>
                {templates.data.items.map((x) => (
                  <option key={x.id} value={x.id} disabled={!x.availableInPlan}>
                    {x.name} · {x.rewardText}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          <RulesForm
            key={formKey}
            initial={initial}
            services={active}
            allowedModels={templates.data?.allowedModels ?? ['per_visit']}
            hasVersion={!!v}
            submitLabel={t('common.save')}
            onCancel={() => setEditing(false)}
            onSaved={(r) => {
              setEditing(false);
              setSaved({ versionNo: r.version.versionNo, keep: r.activeCyclesKeepPreviousRules });
              void versions.refetch();
            }}
          />
        </Card>
      ) : null}

      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{t('loyalty.history')}</h2>
        {versions.data?.items.length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {versions.data.items.map((x) => (
              <li key={x.id}>
                <strong>v{x.versionNo}</strong> · {formatDate(x.createdAt, i18n.language)} · {describeRules(t, i18n.language, d.tenant.currency, x)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">—</p>
        )}
      </section>
    </div>
  );
}
