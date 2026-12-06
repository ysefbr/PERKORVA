import { Alert, Badge, Button, CategoryIcon, Field, Input, Select, Skeleton, TableWrap } from '@lp/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { api, cursorQuery, errorText } from '../lib/api.js';
import { date } from '../lib/format.js';
import { statusTone } from './Subscriptions.js';

/** A-03 Tenants list (platform:tenants:read): search and filters, link to A-04. */
interface Row {
  id: string;
  name: string;
  slug: string;
  status: string;
  purged: boolean;
  trialEndsAt: string | null;
  createdAt: string;
  category: { code: string; name: string; iconKey: string };
  planCode: string | null;
  subscriptionStatus: string | null;
  programStatus: string;
  earningModel: string | null;
}

export const TENANT_STATUSES = ['pending', 'trial', 'active', 'past_due', 'suspended', 'cancelled', 'archived'] as const;

export function Tenants() {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const [f, setF] = useState({ q: '', status: '', categoryCode: params.get('categoryCode') ?? '', planCode: '', earningModel: '', trialEndingWithinDays: '' });
  const cats = useQuery({ queryKey: ['categories-lite'], queryFn: () => api<{ items: { code: string; name: { fr: string; en?: string; ar?: string } }[] }>('/categories').catch(() => ({ items: [] })) });
  const list = useInfiniteQuery({
    queryKey: ['tenants', f, i18n.language],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<{ items: Row[]; nextCursor: string | null }>(`/tenants${cursorQuery({ ...f, cursor: pageParam, limit: '50', locale: i18n.language })}`),
    getNextPageParam: (l) => l.nextCursor,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('nav.tenants')}</h1>
      <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
        <Field id="tq" label={t('common.search')}>
          <Input id="tq" value={f.q} placeholder={t('tenants.searchHint')} onChange={(e) => set('q', e.target.value)} />
        </Field>
        <Field id="ts" label={t('common.status')}>
          <Select id="ts" value={f.status} onChange={(e) => set('status', e.target.value)}>
            <option value="">{t('common.any')}</option>
            {TENANT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`tenantStatus.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="tc" label={t('p10.category')}>
          <Select id="tc" value={f.categoryCode} onChange={(e) => set('categoryCode', e.target.value)}>
            <option value="">{t('common.any')}</option>
            {cats.data?.items.map((c) => (
              <option key={c.code} value={c.code}>
                {(c.name as Record<string, string>)[i18n.language] ?? c.name.fr}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="tp" label={t('subs.plan')}>
          <Input id="tp" value={f.planCode} placeholder="starter, pro…" onChange={(e) => set('planCode', e.target.value.trim())} />
        </Field>
        <Field id="tm" label={t('ent.earning_models')}>
          <Select id="tm" value={f.earningModel} onChange={(e) => set('earningModel', e.target.value)}>
            <option value="">{t('common.any')}</option>
            {['per_visit', 'per_service', 'per_amount'].map((m) => (
              <option key={m} value={m}>
                {t(`models.${m}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="tt" label={t('tenants.trialEnding')}>
          <Select id="tt" value={f.trialEndingWithinDays} onChange={(e) => set('trialEndingWithinDays', e.target.value)}>
            <option value="">{t('common.any')}</option>
            {['3', '7', '14'].map((d) => (
              <option key={d} value={d}>
                {t('dash.days', { count: Number(d) })}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {list.isPending ? <Skeleton className="h-40" /> : null}
      {list.isError ? <Alert tone="danger">{errorText(t, list.error)}</Alert> : null}
      {list.isSuccess && !items.length ? <p className="text-neutral-500">{t('tenants.empty')}</p> : null}
      {items.length ? (
        <TableWrap>
          <table className="w-full min-w-[40rem] text-sm">
          <thead className="text-neutral-500">
            <tr>
              <th className="py-2 text-start font-medium">{t('subs.business')}</th>
              <th className="py-2 text-start font-medium">{t('p10.category')}</th>
              <th className="py-2 text-start font-medium">{t('common.status')}</th>
              <th className="py-2 text-start font-medium">{t('subs.plan')}</th>
              <th className="py-2 text-start font-medium">{t('tenants.program')}</th>
              <th className="py-2 text-start font-medium">{t('tenants.created')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
            {items.map((r) => (
              <tr key={r.id}>
                <td className="py-2">
                  <Link className="underline" to={`/tenants/${r.id}`}>
                    {r.name}
                  </Link>
                  <span className="block text-xs text-neutral-500">/{r.slug}</span>
                </td>
                <td className="py-2">
                  <span className="inline-flex items-center gap-2">
                    <CategoryIcon iconKey={r.category.iconKey} className="size-4" />
                    {r.category.name}
                  </span>
                </td>
                <td className="py-2">
                  <Badge tone={statusTone(r.status)}>{t(`tenantStatus.${r.status}`)}</Badge>
                  {r.status === 'trial' ? <span className="block text-xs">{date(r.trialEndsAt, i18n.language)}</span> : null}
                  {r.purged ? <span className="block text-xs">{t('tenants.purged')}</span> : null}
                </td>
                <td className="py-2">{r.planCode ?? '—'}</td>
                <td className="py-2">
                  {t(`programStatus.${r.programStatus}`)}
                  {r.earningModel ? <span className="block text-xs">{t(`models.${r.earningModel}`)}</span> : null}
                </td>
                <td className="py-2">{date(r.createdAt, i18n.language)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </TableWrap>
      ) : null}
      {list.hasNextPage ? (
        <Button variant="secondary" onClick={() => void list.fetchNextPage()}>
          {t('common.more')}
        </Button>
      ) : null}
    </div>
  );
}
