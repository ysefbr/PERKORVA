import { Alert, Badge, Button, Card, Checkbox, Dialog, Field, Input, Select, Skeleton } from '@lp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, errorText } from '../lib/api.js';
import { fromMillimes, tnd, toMillimes } from '../lib/format.js';
import { REAUTH_CANCELLED, useMe, canPlans, useReauth } from '../Shell.js';
import { ALL_KEYS, display, EntitlementEditor, entitlementErrors, type Ents } from './EntitlementEditor.js';

/** A-06 Plans and entitlements (platform:plans; TOTP re-auth for prices). Prices are data [DEC-11]. */
interface PlanRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: 'active' | 'retired';
  currency: string;
  priceMonthlyMinor: number | null;
  priceAnnualMinor: number | null;
  trialDays: number;
  isPublic: boolean;
  sortOrder: number;
  liveSubscriptions: number;
  entitlements: Ents;
}

interface Form {
  code: string;
  name: string;
  status: 'active' | 'retired';
  monthly: string;
  annual: string;
  trialDays: string;
  isPublic: boolean;
  entitlements: Ents;
  reason: string;
}

const toForm = (p: PlanRow | null): Form => ({
  code: p?.code ?? '',
  name: p?.name ?? '',
  status: p?.status ?? 'active',
  monthly: fromMillimes(p?.priceMonthlyMinor),
  annual: fromMillimes(p?.priceAnnualMinor),
  trialDays: String(p?.trialDays ?? 14),
  isPublic: p?.isPublic ?? true,
  entitlements: p?.entitlements ?? { customers_limit: 500, seats_limit: 2, branches_limit: 1, services_limit: 30, earning_models: ['per_visit'], custom_branding: false, apple_wallet: false, google_wallet: false, analytics_advanced: false, notifications: false, export: true },
  reason: '',
});

function PlanEditor({ plan, onClose }: { plan: PlanRow | null; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const { run, dialog } = useReauth();
  const [f, setF] = useState<Form>(() => toForm(plan));
  const [confirmPrice, setConfirmPrice] = useState(false);
  const monthly = toMillimes(f.monthly);
  const annual = toMillimes(f.annual);
  const priceChanged = !!plan && (monthly !== plan.priceMonthlyMinor || annual !== plan.priceAnnualMinor);
  const entsChanged = !plan || JSON.stringify(f.entitlements) !== JSON.stringify(plan.entitlements);
  const valid = f.name.trim() && (plan || /^[a-z0-9_]{2,40}$/.test(f.code)) && monthly !== undefined && annual !== undefined && (monthly !== null || annual !== null);
  const save = useMutation({
    mutationFn: () =>
      run(async () => {
        if (!plan) {
          return api('/plans', { method: 'POST', body: { code: f.code, name: f.name.trim(), priceMonthlyMinor: monthly, priceAnnualMinor: annual, trialDays: Number(f.trialDays), isPublic: f.isPublic, entitlements: f.entitlements } });
        }
        const body: Record<string, unknown> = {};
        if (f.name.trim() !== plan.name) body.name = f.name.trim();
        if (f.status !== plan.status) body.status = f.status;
        if (Number(f.trialDays) !== plan.trialDays) body.trialDays = Number(f.trialDays);
        if (f.isPublic !== plan.isPublic) body.isPublic = f.isPublic;
        if (monthly !== plan.priceMonthlyMinor) body.priceMonthlyMinor = monthly;
        if (annual !== plan.priceAnnualMinor) body.priceAnnualMinor = annual;
        if (Object.keys(body).length) await api(`/plans/${plan.id}`, { method: 'PATCH', body: { ...body, ...(f.reason ? { reason: f.reason } : {}) } });
        if (entsChanged) await api(`/plans/${plan.id}/entitlements`, { method: 'PUT', body: { entitlements: f.entitlements, ...(f.reason ? { reason: f.reason } : {}) } });
        return null;
      }),
    onSuccess: async () => {
      setConfirmPrice(false);
      await qc.invalidateQueries({ queryKey: ['plans'] });
      onClose();
    },
  });
  const errs = save.error instanceof ApiError && save.error.code === 'ENTITLEMENT_INVALID' ? entitlementErrors(save.error.body) : {};
  return (
    <Card className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">{plan ? t('plans.edit', { name: plan.name }) : t('plans.new')}</h2>
      <div className="grid gap-4 md:grid-cols-3">
        {!plan ? (
          <Field id="p-code" label={t('plans.code')} hint={t('plans.codeHint')}>
            <Input id="p-code" dir="ltr" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase() })} />
          </Field>
        ) : null}
        <Field id="p-name" label={t('plans.name')}>
          <Input id="p-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field id="p-month" label={t('plans.monthly')} hint={t('plans.priceHint')}>
          <Input id="p-month" dir="ltr" inputMode="decimal" value={f.monthly} invalid={monthly === undefined} onChange={(e) => setF({ ...f, monthly: e.target.value })} />
        </Field>
        <Field id="p-year" label={t('plans.annual')} hint={t('plans.priceHint')}>
          <Input id="p-year" dir="ltr" inputMode="decimal" value={f.annual} invalid={annual === undefined} onChange={(e) => setF({ ...f, annual: e.target.value })} />
        </Field>
        <Field id="p-trial" label={t('plans.trialDays')}>
          <Input id="p-trial" type="number" min={0} max={90} dir="ltr" value={f.trialDays} onChange={(e) => setF({ ...f, trialDays: e.target.value })} />
        </Field>
        {plan ? (
          <Field id="p-status" label={t('common.status')}>
            <Select id="p-status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Form['status'] })}>
              <option value="active">{t('plans.active')}</option>
              <option value="retired">{t('plans.retired')}</option>
            </Select>
          </Field>
        ) : null}
      </div>
      <Checkbox label={t('plans.public')} checked={f.isPublic} onChange={(e) => setF({ ...f, isPublic: e.target.checked })} />
      <section>
        <h3 className="mb-2 font-semibold">{t('plans.entitlements')}</h3>
        <EntitlementEditor value={f.entitlements} errors={errs} onChange={(entitlements) => setF({ ...f, entitlements })} />
      </section>
      {plan ? (
        <Field id="p-reason" label={t('common.reason')}>
          <Input id="p-reason" maxLength={500} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        </Field>
      ) : null}
      {save.isError && !(save.error instanceof ApiError && save.error.code === REAUTH_CANCELLED) ? <Alert tone="danger">{errorText(t, save.error)}</Alert> : null}
      <div className="flex gap-3">
        <Button disabled={!valid || save.isPending} onClick={() => (priceChanged ? setConfirmPrice(true) : save.mutate())}>
          {t('common.save')}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
      {confirmPrice && plan ? (
        <Dialog title={t('plans.priceConfirmTitle')} onClose={() => setConfirmPrice(false)}>
          <p>
            {t('plans.priceConfirm', {
              from: `${tnd(plan.priceMonthlyMinor, i18n.language)} / ${tnd(plan.priceAnnualMinor, i18n.language)}`,
              to: `${tnd(monthly ?? null, i18n.language)} / ${tnd(annual ?? null, i18n.language)}`,
              count: plan.liveSubscriptions,
            })}
          </p>
          <div className="flex gap-3">
            <Button disabled={save.isPending} onClick={() => save.mutate()}>
              {t('common.confirm')}
            </Button>
            <Button variant="secondary" onClick={() => setConfirmPrice(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </Dialog>
      ) : null}
      {dialog}
    </Card>
  );
}

export function Plans() {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api<{ items: PlanRow[] }>('/plans') });
  const [editing, setEditing] = useState<PlanRow | 'new' | null>(null);
  if (!canPlans(me)) return <Alert tone="danger">{t('errors.FORBIDDEN')}</Alert>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t('nav.plans')}</h1>
        {!editing ? <Button onClick={() => setEditing('new')}>{t('plans.new')}</Button> : null}
      </div>
      <Alert tone="info">{t('plans.note')}</Alert>
      {editing ? <PlanEditor key={editing === 'new' ? 'new' : editing.id} plan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
      {plans.isPending ? <Skeleton className="h-40" /> : null}
      {plans.isError ? <Alert tone="danger">{errorText(t, plans.error)}</Alert> : null}
      {plans.data ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm whitespace-nowrap">
            <thead className="text-neutral-500">
              <tr>
                <th className="px-3 py-2 text-start font-medium">{t('plans.name')}</th>
                <th className="px-3 py-2 text-end font-medium">{t('plans.monthly')}</th>
                <th className="px-3 py-2 text-end font-medium">{t('plans.annual')}</th>
                <th className="px-3 py-2 text-end font-medium">{t('plans.trialDays')}</th>
                {ALL_KEYS.map((k) => (
                  <th key={k} className="px-3 py-2 text-start text-xs font-medium">
                    {t(`ent.${k}`)}
                  </th>
                ))}
                <th className="px-3 py-2 text-end font-medium">{t('plans.live')}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
              {plans.data.items.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2">
                    {p.name} <span className="text-xs text-neutral-500">({p.code})</span> {p.status === 'retired' ? <Badge tone="danger">{t('plans.retired')}</Badge> : null}
                    {!p.isPublic ? <Badge>{t('plans.hidden')}</Badge> : null}
                  </td>
                  <td className="px-3 py-2 text-end" dir="ltr">
                    {tnd(p.priceMonthlyMinor, i18n.language, p.currency)}
                  </td>
                  <td className="px-3 py-2 text-end" dir="ltr">
                    {tnd(p.priceAnnualMinor, i18n.language, p.currency)}
                  </td>
                  <td className="px-3 py-2 text-end">{p.trialDays}</td>
                  {ALL_KEYS.map((k) => (
                    <td key={k} className="px-3 py-2 text-xs">
                      {display(t, k, p.entitlements[k])}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-end">{p.liveSubscriptions}</td>
                  <td className="px-3 py-2 text-end">
                    <Button variant="secondary" onClick={() => setEditing(p)}>
                      {t('common.edit')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
