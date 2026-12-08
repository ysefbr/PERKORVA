import { Alert, Badge, Card, CategoryIcon, Select, Skeleton, TableWrap } from '@lp/ui';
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
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-700 dark:text-accent-cyan">PERKORVA PLATFORM</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('nav.dashboard')}</h1>
        </div>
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
          <Kpi label={t('dash.churn')} value={r.logoChurn === null ? '—' : `${(r.logoChurn * 100).toFixed(1)} %`} hint={t('dash.churnHint')} />
          <Kpi label={t('dash.failedPayments')} value={r.failedPayments} />
        </section>
      ) : null}
      {r && r.mrrTrend.length ? (
        <Card className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold tracking-tight">{t('dash.mrrTrend')}</h2>
            <span className="text-sm text-neutral-500" dir="auto">
              {t('dash.latest', { value: tnd(r.mrrTrend.at(-1)!.mrrMinor, i18n.language, r.currency) })}
            </span>
          </div>
          {/* One series: bars ≤ 24 px with a 2 px gap and a rounded top; the top value and the first and last
              dates label the axes, exact values are in the table below. */}
          <div className="flex gap-2">
            <div className="flex h-36 flex-col justify-between text-end text-[11px] text-neutral-500 tabular-nums" dir="ltr" aria-hidden="true">
              <span>{tnd(maxMrr, i18n.language, r.currency)}</span>
              <span>0</span>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex h-36 items-end gap-1 border-b border-charcoal/10 pb-1 dark:border-white/10" role="img" aria-label={t('dash.mrrTrend')}>
                {r.mrrTrend.map((p) => (
                  <div key={p.date} title={`${date(p.date, i18n.language)} · ${tnd(p.mrrMinor, i18n.language)}`} className="w-full max-w-6 rounded-t bg-brand-600 transition hover:opacity-80 dark:bg-accent-cyan" style={{ height: `${Math.max(4, (p.mrrMinor / maxMrr) * 100)}%` }} />
                ))}
              </div>
              <div className="flex justify-between text-[11px] text-neutral-500" aria-hidden="true">
                <span>{date(r.mrrTrend[0]!.date, i18n.language)}</span>
                {r.mrrTrend.length > 1 ? <span>{date(r.mrrTrend.at(-1)!.date, i18n.language)}</span> : null}
              </div>
            </div>
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer font-medium text-neutral-600 dark:text-neutral-300">{t('dash.table')}</summary>
            <table className="mt-2 text-sm">
              <tbody>
                {r.mrrTrend.map((p) => (
                  <tr key={p.date}>
                    <td className="pe-4 py-0.5">{date(p.date, i18n.language)}</td>
                    <td dir="ltr">{tnd(p.mrrMinor, i18n.language)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </Card>
      ) : null}
      <Card className="flex min-w-0 flex-col gap-3">
        <h2 className="font-semibold tracking-tight">{t('dash.byCategory')}</h2>
        {/* Seven columns do not fit a phone: the table scrolls sideways inside the card, not the page. */}
        <TableWrap>
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="border-b border-charcoal/10 text-xs uppercase tracking-wider text-neutral-500 dark:border-white/10 dark:text-neutral-400">
              <tr>
                <th className="py-2.5 text-start font-semibold">{t('p10.category')}</th>
                <th className="py-2.5 text-end font-semibold">{t('dash.total')}</th>
                {STATUSES.filter((s) => s !== 'archived').map((s) => (
                  <th key={s} className="py-2.5 text-end font-semibold">
                    {t(`tenantStatus.${s}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/10 dark:divide-white/10">
              {d.tenantsByCategory.map((c) => (
                <tr key={c.code} className="transition hover:bg-charcoal/[0.02] dark:hover:bg-white/[0.03]">
                  <td className="py-2.5">
                    <Link className="inline-flex items-center gap-2 font-medium hover:text-brand-700 hover:underline dark:hover:text-accent-cyan" to={`/tenants?categoryCode=${c.code}`}>
                      <CategoryIcon iconKey={c.iconKey} className="size-4 text-brand-600 dark:text-accent-cyan" />
                      {c.name}
                    </Link>
                  </td>
                  <td className="py-2.5 text-end font-bold tabular-nums">{c.total}</td>
                  {STATUSES.filter((s) => s !== 'archived').map((s) => (
                    <td key={s} className="py-2.5 text-end tabular-nums">
                      {c.byStatus[s] ?? 0}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="flex flex-col gap-3">
          <h2 className="font-semibold tracking-tight">{t('dash.trialsEnding')}</h2>
          {d.trialsEndingSoon.length ? (
            <ul className="divide-y divide-charcoal/10 text-sm dark:divide-white/10">
              {d.trialsEndingSoon.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                  <Link className="font-medium text-brand-700 hover:underline dark:text-accent-cyan" to={`/tenants/${x.id}`}>
                    {x.name}
                  </Link>
                  <span className="text-xs text-neutral-500">{date(x.trialEndsAt, i18n.language)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-neutral-500">{t('common.empty')}</p>
          )}
        </Card>
        <Card className="flex flex-col justify-between gap-3">
          <h2 className="font-semibold tracking-tight">{t('wallet.title')}</h2>
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={d.walletHealth.status === 'ok' ? 'success' : d.walletHealth.status === 'attention' ? 'warning' : 'neutral'}>{t(`wallet.status.${d.walletHealth.status}`)}</Badge>
            {d.walletHealth.undelivered ? <span className="text-sm text-neutral-500">{t('wallet.summary', { count: d.walletHealth.undelivered })}</span> : null}
          </div>
        </Card>
      </div>
    </div>
  );
}
