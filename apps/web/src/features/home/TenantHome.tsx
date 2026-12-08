import { Alert, Badge, Card, Select, Skeleton } from '@lp/ui';
import { formatMillimes } from '@lp/contracts/money';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router';
import { api } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can, useBranches } from '../../lib/queries.js';
import type { Overview, RewardRow, Visit } from '../../lib/types.js';
import { VisitsChart, type SeriesPoint } from './VisitsChart.js';
import { AdvancedAnalytics } from './AdvancedAnalytics.js';
import { customerCtaKey, unitLabel } from './display.js';

/** B-03 Dashboard (`/t/:slug`, analytics:read). Staff-role users land on the scanner. */
function Tile({ title, badge, children }: { title: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <Card className="relative flex flex-col gap-2 overflow-hidden">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">{title}</h2>
        {badge ?? null}
      </div>
      {children}
    </Card>
  );
}

const Big = ({ n }: { n: number }) => <p className="text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">{n.toLocaleString()}</p>;

export function TenantHome() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const branches = useBranches(slug);
  const [branchId, setBranchId] = useState('');
  const analytics = can(d, 'analytics:read');
  const overview = useQuery({ queryKey: ['t', slug, 'overview'], queryFn: () => api<Overview>(`/t/${slug}/analytics/overview`), enabled: analytics });
  const from = new Date(Date.now() - 29 * 86_400_000);
  from.setHours(0, 0, 0, 0);
  const series = useQuery({
    queryKey: ['t', slug, 'series', branchId],
    queryFn: () => api<{ series: SeriesPoint[] }>(`/t/${slug}/analytics/visits?granularity=day&from=${from.toISOString()}&to=${new Date().toISOString()}${branchId ? `&branchId=${branchId}` : ''}`),
    enabled: analytics,
  });
  const recent = useQuery({ queryKey: ['t', slug, 'recent-visits'], queryFn: () => api<{ items: Visit[] }>(`/t/${slug}/visits?limit=8&status=confirmed`), enabled: can(d, 'visits:read') });
  const redeemed = useQuery({ queryKey: ['t', slug, 'recent-redeemed', i18n.language], queryFn: () => api<{ items: RewardRow[] }>(`/t/${slug}/rewards?status=redeemed&limit=5&locale=${i18n.language}`), enabled: analytics });

  if (d.membership.role === 'staff') return <Navigate to={`/t/${slug}/scan`} replace />;
  const o = overview.data;
  // Points are shown only when they say something the visit count does not.
  const pointsUnit = o && !o.pointsAreVisits ? { singular: o.unitLabelSingular, plural: o.unitLabelPlural ?? t('dashboard.points') } : null;
  const trend = o ? o.visitsToday - o.visitsSameDayLastWeek : 0;
  const activity = [
    ...(recent.data?.items ?? []).map((v) => ({
      at: v.occurredAt,
      key: v.id,
      text: `${v.customer?.name ?? '—'} · ${v.services.map((s) => s.name).join(', ')}${v.eligibleAmountMinor !== null ? ` · ${formatMillimes(v.eligibleAmountMinor, i18n.language, v.currency ?? d.tenant.currency)}` : ''} · +${v.points}`,
    })),
    ...(redeemed.data?.items ?? []).map((r) => ({ at: r.redeemedAt ?? r.issuedAt, key: r.id, text: t('dashboard.redeemedBy', { reward: r.text, name: r.customerName ?? '—' }) })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 8);
  const time = (iso: string) => new Date(iso).toLocaleString(i18n.language, { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-700 dark:text-accent-cyan">{d.category.name}</p>
          <h1 className="truncate text-2xl font-bold tracking-tight sm:text-3xl">{d.tenant.name}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {can(d, 'qr:resolve') ? (
            <Link to={`/t/${slug}/scan`} className="inline-flex min-h-12 flex-1 items-center justify-center rounded-xl bg-brand-600 px-4 text-sm font-medium text-white shadow-xs transition hover:bg-brand-700 sm:flex-initial">
              {t('dashboard.openScanner')}
            </Link>
          ) : null}
          {can(d, 'customers:create') ? (
            <Link to={`/t/${slug}/customers/new`} className="inline-flex min-h-12 flex-1 items-center justify-center rounded-xl border border-charcoal/15 bg-white px-4 text-sm font-medium transition hover:bg-charcoal/5 sm:flex-initial dark:border-white/15 dark:bg-charcoal-soft dark:hover:bg-white/10">
              {t(customerCtaKey(o?.customers))}
            </Link>
          ) : null}
        </div>
      </div>
      {d.tenant.onboardingStep !== 'done' && d.membership.role === 'owner' ? (
        <Alert tone="info">
          {t('home.finishSetup')}{' '}
          <Link className="underline" to={`/t/${slug}/onboarding`}>
            {t('common.continue')}
          </Link>
        </Alert>
      ) : null}
      {!analytics ? null : overview.isPending ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : overview.isError ? (
        <Alert tone="danger">
          {errorMessage(t, overview.error)}{' '}
          <button type="button" className="underline" onClick={() => void overview.refetch()}>
            {t('common.retry')}
          </button>
        </Alert>
      ) : o ? (
        <>
          {o.customers === 0 ? (
            <Card className="flex flex-col items-start gap-3">
              <p className="font-medium">{t('dashboard.firstCustomer')}</p>
              <div className="flex flex-wrap gap-2">
                <Link to={`/t/${slug}/customers/new`} className="inline-flex min-h-12 items-center rounded-lg bg-brand-600 px-4 font-medium text-white">
                  {t('home.nextCustomer')}
                </Link>
                <Link to={`/t/${slug}/scan`} className="inline-flex min-h-12 items-center rounded-lg px-4 font-medium ring-1 ring-current/20">
                  {t('dashboard.openScanner')}
                </Link>
              </div>
            </Card>
          ) : null}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Tile
              title={t('dashboard.today')}
              badge={trend !== 0 ? <Badge tone={trend > 0 ? 'success' : 'warning'}>{trend > 0 ? `+${trend}` : trend}</Badge> : undefined}
            >
              <div>
                <Big n={o.visitsToday} />
                <p className="text-xs font-medium text-neutral-500">{t('dashboard.visitsWord', { count: o.visitsToday })}</p>
              </div>
              <p className="mt-auto text-xs text-neutral-500">{trend === 0 ? t('dashboard.sameAsLastWeek') : t(trend > 0 ? 'dashboard.upVsLastWeek' : 'dashboard.downVsLastWeek', { n: Math.abs(trend) })}</p>
            </Tile>
            <Tile title={t('dashboard.month')}>
              <div>
                <Big n={o.visitsMonth} />
                <p className="text-xs font-medium text-neutral-500">{t('dashboard.visitsWord', { count: o.visitsMonth })}</p>
              </div>
              {pointsUnit ? (
                <p className="mt-auto text-xs text-neutral-500">
                  {o.pointsMonth.toLocaleString()} {unitLabel(o.pointsMonth, pointsUnit.singular, pointsUnit.plural)}
                </p>
              ) : null}
            </Tile>
            <Tile title={t('nav.customers')} badge={o.newCustomers30d > 0 ? <Badge tone="brand">+{o.newCustomers30d}</Badge> : undefined}>
              <Big n={o.customers} />
              <div className="mt-auto flex flex-col gap-0.5 text-xs text-neutral-500">
                <p>{t('dashboard.new30', { n: o.newCustomers30d })}</p>
                {o.retention90d !== null ? <p>{t('dashboard.retention', { pct: Math.round(o.retention90d * 100) })}</p> : null}
              </div>
            </Tile>
            <Tile title={t('nav.rewards')}>
              <div>
                <Big n={o.rewardsAvailable} />
                <p className="text-xs font-medium text-neutral-500">{t('dashboard.available')}</p>
              </div>
              <p className="mt-auto text-xs text-neutral-500">{t('dashboard.redeemed30', { n: o.rewardsRedeemed30d })}</p>
            </Tile>
          </div>
          <Card className="flex flex-col gap-2">
            {(branches.data?.items.length ?? 0) > 1 ? (
              <div className="w-full sm:w-auto sm:self-end">
                <Select aria-label={t('visit.location')} value={branchId} onChange={(e) => setBranchId(e.target.value)} className="w-full sm:w-auto">
                  <option value="">{t('dashboard.allLocations')}</option>
                  {branches.data!.items.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
            {series.isPending ? <Skeleton className="h-40" /> : null}
            {series.isError ? <Alert tone="danger">{errorMessage(t, series.error)}</Alert> : null}
            {series.data ? <VisitsChart series={series.data.series} title={t('dashboard.chartTitle')} pointsUnit={pointsUnit} /> : null}
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold tracking-tight">{t('dashboard.recent')}</h2>
                <Link className="text-xs font-medium text-brand-700 hover:underline dark:text-accent-cyan" to={`/t/${slug}/visits`}>
                  {t('nav.visits')}
                </Link>
              </div>
              {activity.length ? (
                <ul className="divide-y divide-charcoal/10 text-sm dark:divide-white/10">
                  {activity.map((a) => (
                    <li key={a.key} className="flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0">
                      <span className="text-xs font-medium text-neutral-500">{time(a.at)}</span>
                      <span>{a.text}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-neutral-500">{t('dashboard.noActivity')}</p>
              )}
            </Card>
            <Card className="flex flex-col gap-3">
              <h2 className="font-semibold tracking-tight">{t('dashboard.attention')}</h2>
              <ul className="divide-y divide-charcoal/10 text-sm dark:divide-white/10">
                {o.pendingReviews ? (
                  <li className="py-2.5 first:pt-0 last:pb-0">
                    <Link className="flex items-center justify-between font-medium text-brand-700 hover:underline dark:text-accent-cyan" to={`/t/${slug}/visits?tab=review`}>
                      <span>{t('dashboard.pendingReviews', { n: o.pendingReviews })}</span>
                      <Badge tone="warning">{o.pendingReviews}</Badge>
                    </Link>
                  </li>
                ) : null}
                {o.rewardsExpiring7d ? (
                  <li className="py-2.5 first:pt-0 last:pb-0">
                    <Link className="flex items-center justify-between font-medium hover:underline" to={`/t/${slug}/rewards`}>
                      <span>{t('dashboard.expiring', { n: o.rewardsExpiring7d })}</span>
                      <Badge tone="neutral">{o.rewardsExpiring7d}</Badge>
                    </Link>
                  </li>
                ) : null}
                {o.inactiveCustomers ? (
                  <li className="py-2.5 first:pt-0 last:pb-0">
                    <Link className="flex items-center justify-between font-medium hover:underline" to={`/t/${slug}/customers`}>
                      <span>{t('dashboard.inactive', { n: o.inactiveCustomers, days: o.inactiveDays })}</span>
                      <Badge tone="neutral">{o.inactiveCustomers}</Badge>
                    </Link>
                  </li>
                ) : null}
                {o.writeOffsMonth ? <li className="py-2.5 first:pt-0 last:pb-0">{t('dashboard.writeOffs', { n: o.writeOffsMonth })}</li> : null}
                {!o.pendingReviews && !o.rewardsExpiring7d && !o.inactiveCustomers && !o.writeOffsMonth ? <li className="text-neutral-500">{t('dashboard.allGood')}</li> : null}
              </ul>
            </Card>
          </div>
          <AdvancedAnalytics advanced={o.advanced} retention90d={o.retention90d} />
        </>
      ) : null}
    </div>
  );
}
