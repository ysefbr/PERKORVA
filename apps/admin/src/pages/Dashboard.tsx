import { Alert, Badge, CategoryIcon, Select, Skeleton } from '@lp/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, errorText } from '../lib/api.js';
import { date, tnd } from '../lib/format.js';
import { Kpi } from './common.js';

/** A-02 Platform dashboard (platform:analytics; money with platform:revenue). */
interface Overview {
  periodDays: number;
  tenantsByStatus: Record<string, number>;
  tenantsByCategory: { code: string; name: string; iconKey: string; total: number; byStatus: Record<string, number> }[];
  trialsEndingSoon: { id: string; name: string; slug: string; trialEndsAt: string }[];
  walletHealth: { status: string; providers: { provider: string; enabled: boolean; status: string }[]; undelivered: number; alerts: number };
  revenue: null | { paidTenants: number; mrrMinor: number; currency: string; newSubscriptions: number; cancellations: number; logoChurn: number | null; failedPayments: number; mrrTrend: { date: string; mrrMinor: number }[] };
}

const STATUSES = ['pending', 'trial', 'active', 'past_due', 'suspended', 'cancelled', 'archived'];

export function Dashboard() {
  const { t, i18n } = useTranslation();
  const [period, setPeriod] = useState('30');
  const o = useQuery({ queryKey: ['overview', period, i18n.language], queryFn: () => api<Overview>(`/overview?period=${period}&locale=${i18n.language}`) });
  if (o.isPending) return <Skeleton className="h-64" />;
  if (o.isError) return <Alert tone="danger">{errorText(t, o.error)}</Alert>;
  const d = o.data;
  const r = d.revenue;
  const maxMrr = Math.max(1, ...(r?.mrrTrend.map((p) => p.mrrMinor) ?? [1]));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t('nav.dashboard')}</h1>
        <label className="flex items-center gap-2 text-sm">
          {t('dash.period')}
          <Select className="w-32" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {['7', '30', '90', '365'].map((p) => (
              <option key={p} value={p}>
                {t('dash.days', { count: Number(p) })}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label={t('dash.active')} value={d.tenantsByStatus.active ?? 0} />
        <Kpi label={t('dash.trial')} value={d.tenantsByStatus.trial ?? 0} hint={t('dash.trialsSoon', { count: d.trialsEndingSoon.length })} />
        <Kpi label={t('dash.pastDue')} value={(d.tenantsByStatus.past_due ?? 0) + (d.tenantsByStatus.suspended ?? 0)} hint={t('dash.pastDueHint')} />
        {r ? <Kpi label={t('dash.mrr')} value={tnd(r.mrrMinor, i18n.language, r.currency)} hint={t('dash.paid', { count: r.paidTenants })} /> : <Kpi label={t('dash.revenue')} value="—" hint={t('dash.revenueHidden')} />}
      </section>
      {r ? (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Kpi label={t('dash.newSubs')} value={r.newSubscriptions} />
          <Kpi label={t('dash.cancellations')} value={r.cancellations} />
          <Kpi label={t('dash.churn')} value={r.logoChurn === null ? '—' : `${(r.logoChurn * 100).toFixed(1)} %`} />
          <Kpi label={t('dash.failedPayments')} value={r.failedPayments} />
        </section>
      ) : null}
      {r && r.mrrTrend.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">{t('dash.mrrTrend')}</h2>
          {/* One series: bars ≤ 24 px with a 2 px gap and a rounded top; exact values in the table below. */}
          <div className="flex h-32 items-end gap-0.5" role="img" aria-label={t('dash.mrrTrend')}>
            {r.mrrTrend.map((p) => (
              <div key={p.date} title={`${date(p.date, i18n.language)} · ${tnd(p.mrrMinor, i18n.language)}`} className="w-full max-w-6 rounded-t bg-brand-600 dark:bg-brand-500" style={{ height: `${Math.max(2, (p.mrrMinor / maxMrr) * 100)}%` }} />
            ))}
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer">{t('dash.table')}</summary>
            <table className="mt-2 text-sm">
              <tbody>
                {r.mrrTrend.map((p) => (
                  <tr key={p.date}>
                    <td className="pe-4">{date(p.date, i18n.language)}</td>
                    <td dir="ltr">{tnd(p.mrrMinor, i18n.language)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>
      ) : null}
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{t('dash.byCategory')}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-neutral-500">
              <tr>
                <th className="py-1 text-start font-medium">{t('p10.category')}</th>
                <th className="py-1 text-end font-medium">{t('dash.total')}</th>
                {STATUSES.filter((s) => s !== 'archived').map((s) => (
                  <th key={s} className="py-1 text-end font-medium">
                    {t(`tenantStatus.${s}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
              {d.tenantsByCategory.map((c) => (
                <tr key={c.code}>
                  <td className="py-1">
                    <Link className="inline-flex items-center gap-2 underline" to={`/tenants?categoryCode=${c.code}`}>
                      <CategoryIcon iconKey={c.iconKey} className="size-4" />
                      {c.name}
                    </Link>
                  </td>
                  <td className="py-1 text-end font-semibold">{c.total}</td>
                  {STATUSES.filter((s) => s !== 'archived').map((s) => (
                    <td key={s} className="py-1 text-end">
                      {c.byStatus[s] ?? 0}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{t('dash.trialsEnding')}</h2>
        {d.trialsEndingSoon.length ? (
          <ul className="text-sm">
            {d.trialsEndingSoon.map((x) => (
              <li key={x.id}>
                <Link className="underline" to={`/tenants/${x.id}`}>
                  {x.name}
                </Link>{' '}
                · {date(x.trialEndsAt, i18n.language)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">{t('common.empty')}</p>
        )}
      </section>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        {t('wallet.title')} <Badge tone={d.walletHealth.status === 'ok' ? 'success' : d.walletHealth.status === 'attention' ? 'warning' : 'neutral'}>{t(`wallet.status.${d.walletHealth.status}`)}</Badge>
        {d.walletHealth.undelivered ? <span className="text-neutral-500">{t('wallet.summary', { count: d.walletHealth.undelivered })}</span> : null}
      </p>
    </div>
  );
}
