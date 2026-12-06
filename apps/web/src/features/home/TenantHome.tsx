import { Alert, Card, Select, Skeleton } from '@lp/ui';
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

/** B-03 Dashboard (`/t/:slug`, analytics:read). Staff-role users land on the scanner. */
function Tile({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="relative flex flex-col gap-1 overflow-hidden">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">{title}</h2>
        <span className="size-2 rounded-full bg-brand-600 dark:bg-accent-cyan" aria-hidden="true" />
      </div>
      {children}
    </Card>
  );
}

const Big = ({ n }: { n: number }) => <p className="text-3xl font-bold tracking-tight">{n.toLocaleString()}</p>;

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
  const unit = o?.unitLabelPlural ?? t('dashboard.points');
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
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{d.tenant.name}</h1>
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
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile title={t('dashboard.today')}>
              <Big n={o.visitsToday} />
              <p className="text-sm">{t('dashboard.visitsWord')}</p>
              <p className="text-sm text-neutral-500">{trend === 0 ? t('dashboard.sameAsLastWeek') : t(trend > 0 ? 'dashboard.upVsLastWeek' : 'dashboard.downVsLastWeek', { n: Math.abs(trend) })}</p>
            </Tile>
            <Tile title={t('dashboard.month')}>
              <Big n={o.visitsMonth} />
              <p className="text-sm">{t('dashboard.visitsWord')}</p>
              <p className="text-sm text-neutral-500">
                {o.pointsMonth.toLocaleString()} {unit}
              </p>
            </Tile>
            <Tile title={t('nav.customers')}>
              <Big n={o.customers} />
              <p className="text-sm text-neutral-500">{t('dashboard.new30', { n: o.newCustomers30d })}</p>
              {o.retention90d !== null ? <p className="text-sm text-neutral-500">{t('dashboard.retention', { pct: Math.round(o.retention90d * 100) })}</p> : null}
            </Tile>
            <Tile title={t('nav.rewards')}>
              <Big n={o.rewardsAvailable} />
              <p className="text-sm">{t('dashboard.available')}</p>
              <p className="text-sm text-neutral-500">{t('dashboard.redeemed30', { n: o.rewardsRedeemed30d })}</p>
            </Tile>
          </div>
          <Card className="flex flex-col gap-2">
            {(branches.data?.items.length ?? 0) > 1 ? (
              <div className="self-end">
                <Select aria-label={t('visit.location')} value={branchId} onChange={(e) => setBranchId(e.target.value)} className="w-auto">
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
            {series.data ? <VisitsChart series={series.data.series} title={t('dashboard.chartTitle')} unit={unit} /> : null}
          </Card>
          <div className="grid gap-3 lg:grid-cols-2">
            <Card className="flex flex-col gap-2">
              <h2 className="font-semibold">{t('dashboard.recent')}</h2>
              {activity.length ? (
                <ul className="flex flex-col gap-1 text-sm">
                  {activity.map((a) => (
                    <li key={a.key}>
                      <span className="text-neutral-500">{time(a.at)}</span> {a.text}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-neutral-500">{t('dashboard.noActivity')}</p>
              )}
            </Card>
            <Card className="flex flex-col gap-2">
              <h2 className="font-semibold">{t('dashboard.attention')}</h2>
              <ul className="flex flex-col gap-1 text-sm">
                {o.pendingReviews ? (
                  <li>
                    <Link className="underline" to={`/t/${slug}/visits?tab=review`}>
                      {t('dashboard.pendingReviews', { n: o.pendingReviews })}
                    </Link>
                  </li>
                ) : null}
                {o.rewardsExpiring7d ? (
                  <li>
                    <Link className="underline" to={`/t/${slug}/rewards`}>
                      {t('dashboard.expiring', { n: o.rewardsExpiring7d })}
                    </Link>
                  </li>
                ) : null}
                {o.inactiveCustomers ? (
                  <li>
                    <Link className="underline" to={`/t/${slug}/customers`}>
                      {t('dashboard.inactive', { n: o.inactiveCustomers, days: o.inactiveDays })}
                    </Link>
                  </li>
                ) : null}
                {o.writeOffsMonth ? <li>{t('dashboard.writeOffs', { n: o.writeOffsMonth })}</li> : null}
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
