import { Alert, Badge, Button, Card, Input, Spinner } from '@lp/ui';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, API_BASE, isApiError } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { formatDate } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can, keys } from '../../lib/queries.js';
import type { CustomerListItem, ExportJob } from '../../lib/types.js';

type Filter = 'active' | 'reward' | 'inactive' | 'deactivated' | 'all';

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setV(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return v;
}

/** Customer export (owner; entitlement `export`): request → poll → download (§13.7). */
function ExportButton({ filter }: { filter: Filter }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const [id, setId] = useState<string | null>(null);
  const request = useMutation({
    mutationFn: () =>
      api<{ exportId: string }>(`/t/${d.tenant.slug}/customers/exports`, {
        method: 'POST',
        body: { filters: filter === 'active' || filter === 'deactivated' ? { status: filter } : {} },
      }),
    onSuccess: (r) => setId(r.exportId),
  });
  const job = useQuery({
    queryKey: ['t', d.tenant.slug, 'export', id],
    queryFn: () => api<ExportJob>(`/t/${d.tenant.slug}/exports/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data && q.state.data.status !== 'queued' && q.state.data.status !== 'running' ? false : 2000),
  });
  if (job.data?.status === 'ready' && job.data.downloadUrl) {
    return (
      <a href={`${API_BASE}${job.data.downloadUrl}`} className="inline-flex min-h-12 items-center rounded-lg px-4 font-medium ring-1 ring-current/20" download>
        {t('customers.export.download', { count: job.data.rowCount ?? 0 })}
      </a>
    );
  }
  return (
    <span className="flex flex-col gap-1">
      <Button variant="secondary" disabled={request.isPending || (!!id && job.data?.status !== 'failed')} onClick={() => request.mutate()}>
        {id && job.data?.status !== 'failed' ? t('customers.export.preparing') : t('customers.export.start')}
      </Button>
      {request.isError ? (
        <span className="text-sm text-danger-600">
          {isApiError(request.error, 'FEATURE_NOT_IN_PLAN') ? t('customers.export.notInPlan') : errorMessage(t, request.error)}
        </span>
      ) : null}
      {job.data?.status === 'failed' ? <span className="text-sm text-danger-600">{t('customers.export.failed')}</span> : null}
    </span>
  );
}

/** B-05 Customer list and search (`/t/:slug/customers`, customers:read). */
export function Customers() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('active');
  const q = useDebounced(search.trim());

  const list = useInfiniteQuery({
    queryKey: [...keys.customers(slug), q, filter],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ limit: '25', locale: i18n.language });
      if (q) p.set('q', q);
      if (filter === 'active' || filter === 'deactivated') p.set('status', filter);
      if (filter === 'inactive') p.set('inactiveDays', String(d.settings.inactiveCustomerDays));
      if (filter === 'reward') p.set('hasReward', 'true');
      if (pageParam) p.set('cursor', pageParam);
      return api<{ items: CustomerListItem[]; nextCursor: string | null }>(`/t/${slug}/customers?${p.toString()}`);
    },
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const digits = q.replace(/\D/g, '');
  const chips: { id: Filter; label: string }[] = [
    { id: 'active', label: t('customers.filters.active') },
    { id: 'reward', label: t('customers.filters.reward') },
    { id: 'inactive', label: t('customers.filters.inactive', { days: d.settings.inactiveCustomerDays }) },
    { id: 'deactivated', label: t('customers.filters.deactivated') },
    { id: 'all', label: t('customers.filters.all') },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t('customers.title')}</h1>
        <div className="flex flex-wrap items-start gap-2">
          {can(d, 'customers:export') ? <ExportButton filter={filter} /> : null}
          {can(d, 'customers:create') ? (
            <Link to={`/t/${slug}/customers/new`} className="inline-flex min-h-12 items-center rounded-lg bg-brand-600 px-4 font-medium text-white">
              {t('customers.register')}
            </Link>
          ) : null}
        </div>
      </div>
      <Input type="search" aria-label={t('customers.searchLabel')} placeholder={t('customers.searchPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="-mx-4 flex flex-nowrap gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0" role="group" aria-label={t('customers.filterLabel')}>
        {chips.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={filter === c.id}
            onClick={() => setFilter(c.id)}
            className={`min-h-11 shrink-0 rounded-full px-3.5 text-sm ring-1 ring-current/20 ${filter === c.id ? 'bg-brand-600 text-white ring-brand-600' : ''}`}
          >
            {c.label}
          </button>
        ))}
      </div>
      {list.isPending ? <Spinner label={t('common.loading')} /> : null}
      {list.isError ? <Alert tone="danger">{errorMessage(t, list.error)}</Alert> : null}
      {list.isSuccess && items.length === 0 ? (
        <Card className="flex flex-col items-start gap-3">
          <p>{q ? t('customers.noMatch') : t('customers.empty')}</p>
          {can(d, 'customers:create') ? (
            <Link
              to={`/t/${slug}/customers/new${digits.length >= 8 ? `?phone=${encodeURIComponent(q)}` : ''}`}
              className="inline-flex min-h-12 items-center rounded-lg bg-brand-600 px-4 font-medium text-white"
            >
              {digits.length >= 8 ? t('customers.registerWithPhone') : t('customers.register')}
            </Link>
          ) : null}
        </Card>
      ) : null}
      <ul className="flex flex-col divide-y divide-neutral-200 rounded-xl border border-neutral-200 dark:divide-neutral-700 dark:border-neutral-700">
        {items.map((c) => (
          <li key={c.id}>
            <Link to={`/t/${slug}/customers/${c.id}`} className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-2.5 hover:bg-neutral-50 dark:hover:bg-neutral-800">
              <span className="min-w-0">
                <span className="font-medium">{[c.firstName, c.lastName].filter(Boolean).join(' ')}</span>{' '}
                {c.status !== 'active' ? <Badge tone="danger">{t(`customers.status.${c.status}`)}</Badge> : null}
                <span className="block text-sm text-neutral-500">
                  <span dir="ltr">{c.phoneMasked ?? '—'}</span> · <span className="font-mono">{c.memberCode}</span>
                </span>
              </span>
              <span className="flex flex-col items-end text-sm">
                {c.progress ? (
                  <span dir="auto">
                    {c.progress.earnedPoints}/{c.progress.requiredPoints} {c.progress.unitLabelPlural}
                    {c.availableRewards?.length ? <Badge tone="success">{t('loyalty.rewardsCount', { count: c.availableRewards.length })}</Badge> : null}
                  </span>
                ) : null}
                <span className="text-neutral-500">{t('customers.lastVisit', { date: formatDate(c.lastVisitAt, i18n.language) })}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {list.hasNextPage ? (
        <div>
          <Button variant="secondary" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
            {t('customers.more')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
