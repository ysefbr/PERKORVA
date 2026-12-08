import { Alert, Card, Select, Skeleton } from '@lp/ui';
import { formatMillimes } from '@lp/contracts/money';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can } from '../../lib/queries.js';

interface CustomerStats { returning: number | null; medianDaysBetweenVisits: number | null; new: number; active60d: number }
interface Spend { currency: string; visitsWithAmount: number; spendMinor: number; averagePerVisitMinor: number | null; averagePerCustomerMinor: number | null }
interface RewardStats { issued: number; redeemed: number; redemptionRate: number | null; valueGivenMinor: number | null; cycleCompletion: { started: number; completed: number; rate: number | null } | null }
interface Reviews {
  pending: number;
  pendingOlderThan7d: number;
  medianHoursToReview: number | null;
  overrides: { total: number; increased: number; decreased: number; flaggedAmountRate: number | null } | null;
}
interface Staff { members: { id: string; name: string; visits: number; voids: number; redemptions: number; amountOverrides: number }[]; roster: { id: string; name: string; visits: number }[] }

const PERIODS = [30, 90, 365] as const;
const pct = (x: number | null) => (x === null ? null : `${Math.round(x * 1000) / 10} %`);

/** A figure with its label; `null` means there is not enough data yet, said in words rather than a dash. */
function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string | undefined }) {
  const { t } = useTranslation();
  return (
    <div>
      <dt className="text-xs text-neutral-500">{label}</dt>
      {value === null || value === undefined ? <dd className="py-1 text-sm text-neutral-500">{t('dashboard.adv.noData')}</dd> : <dd className="text-xl font-semibold">{value}</dd>}
      {hint ? <p className="text-xs text-neutral-500">{hint}</p> : null}
    </div>
  );
}

/**
 * B-03 "Advanced (plan)": retention, visit frequency, spend, reward outcomes, reviews and amount
 * overrides, staff activity (§17, `analytics_advanced`). Same definitions for every category.
 */
export function AdvancedAnalytics({ advanced, retention90d }: { advanced: boolean; retention90d: number | null }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const range = `from=${new Date(Date.now() - days * 86_400_000).toISOString()}&to=${new Date().toISOString()}`;
  const key = (k: string) => ['t', slug, 'analytics', k, days];
  const customers = useQuery({ queryKey: key('customers'), queryFn: () => api<CustomerStats>(`/t/${slug}/analytics/customers?${range}`), enabled: advanced });
  const spend = useQuery({ queryKey: key('spend'), queryFn: () => api<Spend>(`/t/${slug}/analytics/spend?${range}`), enabled: advanced });
  const rewards = useQuery({ queryKey: key('rewards'), queryFn: () => api<RewardStats>(`/t/${slug}/analytics/rewards?${range}`), enabled: advanced });
  const reviews = useQuery({ queryKey: key('reviews'), queryFn: () => api<Reviews>(`/t/${slug}/analytics/reviews?${range}`), enabled: advanced });
  const staffAllowed = advanced && can(d, 'analytics:staff');
  const staff = useQuery({ queryKey: key('staff'), queryFn: () => api<Staff>(`/t/${slug}/analytics/staff?${range}`), enabled: staffAllowed });

  if (!advanced) {
    return (
      <Card className="text-sm">
        <h2 className="font-semibold">{t('dashboard.adv.title')}</h2>
        <p className="text-neutral-600 dark:text-neutral-400">{t('dashboard.adv.locked')}</p>
      </Card>
    );
  }
  const money = (m: number | null | undefined, currency = 'TND') => (m === null || m === undefined ? null : formatMillimes(m, i18n.language, currency));
  const failed = [customers, spend, rewards, reviews].find((q) => q.isError);
  return (
    <section className="flex flex-col gap-3" aria-label={t('dashboard.adv.title')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('dashboard.adv.title')}</h2>
        <Select aria-label={t('dashboard.adv.period')} value={String(days)} onChange={(e) => setDays(Number(e.target.value) as (typeof PERIODS)[number])} className="max-w-48">
          {PERIODS.map((p) => (
            <option key={p} value={p}>
              {t('dashboard.adv.lastDays', { n: p })}
            </option>
          ))}
        </Select>
      </div>
      {failed ? <Alert tone="danger">{errorMessage(t, failed.error)}</Alert> : null}
      <div className="grid gap-3 md:grid-cols-2">
        <Card>
          <h3 className="mb-2 font-semibold">{t('dashboard.adv.loyalty')}</h3>
          {customers.data ? (
            <dl className="grid grid-cols-2 gap-3">
              <Stat label={t('dashboard.adv.retention')} value={pct(retention90d)} hint={t('dashboard.adv.retentionHint')} />
              <Stat label={t('dashboard.adv.returning')} value={customers.data.returning} />
              <Stat label={t('dashboard.adv.frequency')} value={customers.data.medianDaysBetweenVisits === null ? null : t('dashboard.adv.daysValue', { n: customers.data.medianDaysBetweenVisits })} />
              <Stat label={t('dashboard.adv.newCustomers')} value={customers.data.new} />
            </dl>
          ) : (
            <Skeleton className="h-24" />
          )}
        </Card>
        <Card>
          <h3 className="mb-2 font-semibold">{t('dashboard.adv.spend')}</h3>
          {spend.data ? (
            spend.data.visitsWithAmount ? (
              <dl className="grid grid-cols-2 gap-3">
                <Stat label={t('dashboard.adv.spendTotal')} value={money(spend.data.spendMinor, spend.data.currency)} />
                <Stat label={t('dashboard.adv.perVisit')} value={money(spend.data.averagePerVisitMinor, spend.data.currency)} />
                <Stat label={t('dashboard.adv.perCustomer')} value={money(spend.data.averagePerCustomerMinor, spend.data.currency)} />
                <Stat label={t('dashboard.adv.withAmount')} value={spend.data.visitsWithAmount} />
              </dl>
            ) : (
              <p className="text-sm text-neutral-500">{t('dashboard.adv.noAmounts')}</p>
            )
          ) : (
            <Skeleton className="h-24" />
          )}
        </Card>
        <Card>
          <h3 className="mb-2 font-semibold">{t('dashboard.adv.rewards')}</h3>
          {rewards.data && rewards.data.issued === 0 && rewards.data.redeemed === 0 ? (
            <p className="text-sm text-neutral-500">{t('dashboard.adv.noRewards')}</p>
          ) : rewards.data ? (
            <dl className="grid grid-cols-2 gap-3">
              <Stat label={t('dashboard.adv.redemptionRate')} value={pct(rewards.data.redemptionRate)} hint={t('dashboard.adv.redemptionHint')} />
              <Stat label={t('dashboard.adv.valueGiven')} value={money(rewards.data.valueGivenMinor)} />
              <Stat label={t('dashboard.adv.cycleCompletion')} value={pct(rewards.data.cycleCompletion?.rate ?? null)} hint={t('dashboard.adv.cycleHint')} />
              <Stat label={t('dashboard.adv.issued')} value={rewards.data.issued} />
            </dl>
          ) : (
            <Skeleton className="h-24" />
          )}
        </Card>
        <Card>
          <h3 className="mb-2 font-semibold">{t('dashboard.adv.reviews')}</h3>
          {reviews.data && reviews.data.pending === 0 && reviews.data.medianHoursToReview === null && !reviews.data.overrides?.total ? (
            <p className="text-sm text-neutral-500">{t('dashboard.adv.noReviews')}</p>
          ) : reviews.data ? (
            <dl className="grid grid-cols-2 gap-3">
              <Stat label={t('dashboard.adv.pending')} value={reviews.data.pending} hint={reviews.data.pendingOlderThan7d ? t('dashboard.adv.olderThan7', { n: reviews.data.pendingOlderThan7d }) : undefined} />
              <Stat label={t('dashboard.adv.reviewTime')} value={reviews.data.medianHoursToReview === null ? null : t('dashboard.adv.hoursValue', { n: reviews.data.medianHoursToReview })} />
              <Stat label={t('dashboard.adv.overrides')} value={reviews.data.overrides ? `▲ ${reviews.data.overrides.increased} · ▼ ${reviews.data.overrides.decreased}` : null} />
              <Stat label={t('dashboard.adv.flaggedRate')} value={pct(reviews.data.overrides?.flaggedAmountRate ?? null)} />
            </dl>
          ) : (
            <Skeleton className="h-24" />
          )}
        </Card>
      </div>
      {staffAllowed && staff.data ? (
        <Card>
          <h3 className="mb-2 font-semibold">{t('dashboard.adv.staff')}</h3>
          {/* Phones: one block per member; wider screens: the table. */}
          <ul className="flex flex-col divide-y divide-charcoal/10 text-sm sm:hidden dark:divide-white/10">
            {staff.data.members.map((m) => (
              <li key={m.id} className="py-2 first:pt-0">
                <p className="font-medium">{m.name}</p>
                <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
                  {([['visits', m.visits], ['redemptions', m.redemptions], ['voids', m.voids], ['overrides', m.amountOverrides]] as const).map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-2">
                      <dt className="text-neutral-500">{t(`dashboard.adv.col.${k}`)}</dt>
                      <dd className="tabular-nums">{v}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <table className="hidden w-full text-sm sm:table">
            <thead>
              <tr className="text-neutral-500">
                {(['member', 'visits', 'redemptions', 'voids', 'overrides'] as const).map((k) => (
                  <th key={k} className="py-1 text-start">
                    {t(`dashboard.adv.col.${k}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {staff.data.members.map((m) => (
                <tr key={m.id} className="border-t border-neutral-200 dark:border-neutral-700">
                  <td className="py-1">{m.name}</td>
                  <td className="py-1">{m.visits}</td>
                  <td className="py-1">{m.redemptions}</td>
                  <td className="py-1">{m.voids}</td>
                  <td className="py-1">{m.amountOverrides}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {staff.data.roster.length ? (
            <p className="mt-2 text-sm">
              {t('dashboard.adv.roster')}: {staff.data.roster.map((r) => `${r.name} (${r.visits})`).join(' · ')}
            </p>
          ) : null}
        </Card>
      ) : null}
    </section>
  );
}
