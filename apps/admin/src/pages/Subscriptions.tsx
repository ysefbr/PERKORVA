import { Alert, Badge, Button, Card, Field, Input, Select, Skeleton, TableWrap } from '@lp/ui';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, cursorQuery, errorText } from '../lib/api.js';
import { date, isoToLocal, localToIso, tnd } from '../lib/format.js';
import { EntitlementEditor, entitlementErrors, type Ents } from './EntitlementEditor.js';

/** A-05 Subscription management (platform:billing): plan, trial end, overrides with expiry. */
interface SubRow {
  id: string;
  status: string;
  interval: 'month' | 'year';
  priceMinor: number;
  currency: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  hasOverrides: boolean;
  overridesExpireAt: string | null;
  tenant: { id: string; name: string; slug: string; status: string };
  plan: { code: string; name: string };
}
interface SubDetail extends Omit<SubRow, 'hasOverrides' | 'plan'> {
  currentPeriodStart: string;
  graceEndsAt: string | null;
  pendingChange: { planCode: string; planName: string; interval: string } | null;
  plan: { code: string; name: string; entitlements: Ents };
  entitlementOverrides: Ents;
}
interface PlanItem {
  code: string;
  name: string;
  status: string;
}

const STATUSES = ['incomplete', 'trialing', 'active', 'past_due', 'suspended', 'cancelled'] as const;
export const statusTone = (s: string) => (['active', 'paid', 'succeeded', 'verified'].includes(s) ? 'success' : ['trialing', 'issued', 'pending', 'incomplete'].includes(s) ? 'brand' : ['past_due', 'needs_review', 'partially_refunded', 'unmatched'].includes(s) ? 'warning' : ['suspended', 'failed', 'void', 'rejected', 'uncollectible', 'cancelled'].includes(s) ? 'danger' : 'neutral');

function Editor({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ['subscription', id], queryFn: () => api<SubDetail>(`/subscriptions/${id}`) });
  const plans = useQuery({ queryKey: ['plans-public'], queryFn: () => api<{ items: PlanItem[] }>('/plans') });
  const [form, setForm] = useState<{ trialEndsAt: string; planCode: string; overrides: Ents; expires: string; reason: string } | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const d = detail.data!;
      const f = form!;
      const body: Record<string, unknown> = { reason: f.reason.trim() };
      if (d.status === 'trialing' && f.trialEndsAt !== isoToLocal(d.trialEndsAt)) body.trialEndsAt = localToIso(f.trialEndsAt);
      if (f.planCode !== d.plan.code) body.planCode = f.planCode;
      if (JSON.stringify(f.overrides) !== JSON.stringify(d.entitlementOverrides)) body.entitlementOverrides = f.overrides;
      if (f.expires !== isoToLocal(d.overridesExpireAt)) body.overridesExpireAt = f.expires ? localToIso(f.expires) : null;
      return api<SubDetail>(`/subscriptions/${id}`, { method: 'PATCH', body });
    },
    onSuccess: async (d) => {
      qc.setQueryData(['subscription', id], d);
      await qc.invalidateQueries({ queryKey: ['subscriptions'] });
      setForm(null);
    },
  });
  if (detail.isPending) return <Skeleton className="h-64" />;
  if (detail.isError) return <Alert tone="danger">{errorText(t, detail.error)}</Alert>;
  const d = detail.data;
  const f = form ?? { trialEndsAt: isoToLocal(d.trialEndsAt), planCode: d.plan.code, overrides: d.entitlementOverrides, expires: isoToLocal(d.overridesExpireAt), reason: '' };
  const update = (patch: Partial<typeof f>) => setForm({ ...f, ...patch });
  const errs = save.error instanceof ApiError && save.error.code === 'ENTITLEMENT_INVALID' ? entitlementErrors(save.error.body) : {};
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            {d.tenant.name} <span className="text-sm font-normal text-neutral-500">/{d.tenant.slug}</span>
          </h2>
          <p className="text-sm">
            <Badge tone={statusTone(d.status)}>{t(`subStatus.${d.status}`)}</Badge> {d.plan.name} · <span dir="ltr">{tnd(d.priceMinor, i18n.language, d.currency)}</span> / {t(`interval.${d.interval}`)} ·{' '}
            {t('subs.period', { from: date(d.currentPeriodStart, i18n.language), to: date(d.currentPeriodEnd, i18n.language) })}
          </p>
          {d.pendingChange ? <p className="text-sm">{t('subs.pending', { plan: d.pendingChange.planName, interval: t(`interval.${d.pendingChange.interval}`) })}</p> : null}
        </div>
        <Button variant="secondary" onClick={onClose}>
          {t('common.close')}
        </Button>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {d.status === 'trialing' ? (
          <Field id="trial-end" label={t('subs.trialEnd')}>
            <Input id="trial-end" type="datetime-local" value={f.trialEndsAt} onChange={(e) => update({ trialEndsAt: e.target.value })} />
          </Field>
        ) : null}
        <Field id="plan" label={t('subs.plan')} hint={t('subs.planHint')}>
          <Select id="plan" value={f.planCode} onChange={(e) => update({ planCode: e.target.value })}>
            {(plans.data?.items.length ? plans.data.items : [{ code: d.plan.code, name: d.plan.name, status: 'active' }])
              .filter((p) => p.status === 'active' || p.code === d.plan.code)
              .map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field id="expires" label={t('subs.overridesExpire')} hint={t('subs.overridesExpireHint')}>
          <Input id="expires" type="datetime-local" value={f.expires} onChange={(e) => update({ expires: e.target.value })} />
        </Field>
      </div>
      <section>
        <h3 className="mb-2 font-semibold">{t('subs.overrides')}</h3>
        <EntitlementEditor partial value={f.overrides} inherited={d.plan.entitlements} errors={errs} onChange={(overrides) => update({ overrides })} />
      </section>
      <Field id="reason" label={t('common.reason')} hint={t('common.reasonHint')}>
        <Input id="reason" maxLength={500} value={f.reason} onChange={(e) => update({ reason: e.target.value })} />
      </Field>
      {save.isError ? <Alert tone="danger">{errorText(t, save.error)}</Alert> : null}
      <div className="flex gap-3">
        <Button disabled={!form || f.reason.trim().length < 5 || save.isPending} onClick={() => save.mutate()}>
          {t('common.save')}
        </Button>
        {form ? (
          <Button variant="secondary" onClick={() => setForm(null)}>
            {t('common.reset')}
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

export function Subscriptions() {
  const { t, i18n } = useTranslation();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const list = useInfiniteQuery({
    queryKey: ['subscriptions', q, status],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<{ items: SubRow[]; nextCursor: string | null }>(`/subscriptions${cursorQuery({ q, status, cursor: pageParam, limit: '50' })}`),
    getNextPageParam: (l) => l.nextCursor,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('nav.subscriptions')}</h1>
      {selected ? <Editor id={selected} onClose={() => setSelected(null)} /> : null}
      <div className="flex flex-wrap gap-3">
        <Field id="q" label={t('common.search')}>
          <Input id="q" value={q} placeholder={t('subs.searchHint')} onChange={(e) => setQ(e.target.value)} />
        </Field>
        <Field id="st" label={t('common.status')}>
          <Select id="st" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{t('common.any')}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`subStatus.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {list.isPending ? <Skeleton className="h-40" /> : null}
      {list.isError ? <Alert tone="danger">{errorText(t, list.error)}</Alert> : null}
      {list.isSuccess && !items.length ? <p className="text-neutral-500">{t('common.empty')}</p> : null}
      {items.length ? (
        <TableWrap>
          <table className="w-full min-w-[36rem] text-sm">
          <thead className="text-neutral-500">
            <tr>
              <th className="py-2 text-start font-medium">{t('subs.business')}</th>
              <th className="py-2 text-start font-medium">{t('subs.plan')}</th>
              <th className="py-2 text-start font-medium">{t('common.status')}</th>
              <th className="py-2 text-start font-medium">{t('subs.dates')}</th>
              <th className="py-2 text-start font-medium">{t('subs.overrides')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
            {items.map((s) => (
              <tr key={s.id} className="cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800" onClick={() => setSelected(s.id)}>
                <td className="py-2">
                  <button type="button" className="text-start underline" onClick={() => setSelected(s.id)}>
                    {s.tenant.name}
                  </button>
                  <span className="block text-xs text-neutral-500">/{s.tenant.slug}</span>
                </td>
                <td className="py-2">
                  {s.plan.name} · {t(`interval.${s.interval}`)}
                </td>
                <td className="py-2">
                  <Badge tone={statusTone(s.status)}>{t(`subStatus.${s.status}`)}</Badge>
                  {s.cancelAtPeriodEnd ? <span className="block text-xs">{t('subs.cancelling')}</span> : null}
                </td>
                <td className="py-2">{s.status === 'trialing' ? t('subs.trialUntil', { date: date(s.trialEndsAt, i18n.language) }) : t('subs.until', { date: date(s.currentPeriodEnd, i18n.language) })}</td>
                <td className="py-2">{s.hasOverrides ? (s.overridesExpireAt ? t('subs.overridesUntil', { date: date(s.overridesExpireAt, i18n.language) }) : t('common.yes')) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </TableWrap>
      ) : null}
      {list.hasNextPage ? (
        <Button variant="secondary" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          {t('common.more')}
        </Button>
      ) : null}
    </div>
  );
}

