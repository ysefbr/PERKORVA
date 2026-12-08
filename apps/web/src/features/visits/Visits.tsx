import { Alert, Badge, Button, Field, Input, Select, Skeleton, Tabs } from '@lp/ui';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { api, newIdempotencyKey } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { formatDateTime } from '../../lib/format.js';
import { formatMillimes } from '@lp/contracts/money';
import { useTenantDetails } from '../../lib/outlet.js';
import { can, useBranches, useInvalidateTenant, useMembers, useRoster } from '../../lib/queries.js';
import type { Visit } from '../../lib/types.js';
import { PartialRefundDialog, VoidDialog } from './VisitDialogs.js';

/** B-09 Visit history, void, review and partial refunds (`/t/:slug/visits`, visits:read). */
type Dialog = { kind: 'void'; visit: Visit } | { kind: 'refund'; visit: Visit } | null;

function ReviewActions({ visit, onVoid }: { visit: Visit; onVoid: () => void }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const accept = useMutation({
    mutationFn: () => api(`/t/${d.tenant.slug}/visits/${visit.id}/review`, { method: 'POST', headers: { 'Idempotency-Key': newIdempotencyKey() }, body: {} }),
    onSuccess: () => invalidate(),
  });
  return (
    <span className="flex flex-wrap gap-2">
      <Button disabled={accept.isPending} onClick={() => accept.mutate()}>
        {t('review.accept')}
      </Button>
      {/* Voiding is rare and needs a reason in the next step: a quiet text action, not a red block. */}
      <button type="button" className="inline-flex min-h-11 cursor-pointer items-center rounded-xl px-3 text-sm font-medium text-danger-600 transition hover:bg-danger-600/10 dark:text-red-400" onClick={onVoid}>
        {t('void.submit')}
      </button>
      {accept.isError ? <span className="text-sm text-danger-600">{errorMessage(t, accept.error)}</span> : null}
    </span>
  );
}

export function Visits() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const branches = useBranches(slug);
  const members = useMembers(slug, can(d, 'staff:read'));
  const roster = useRoster(slug);
  const reviewer = can(d, 'visits:review');
  const [params] = useSearchParams();
  // The weekly owner digest links to ?tab=review (§11.16).
  const [tab, setTab] = useState<'all' | 'review'>(reviewer && params.get('tab') === 'review' ? 'review' : 'all');
  const [f, setF] = useState({ from: '', to: '', branchId: '', memberId: '', staffMemberId: '', status: '' });
  const [dialog, setDialog] = useState<Dialog>(null);

  const list = useInfiniteQuery({
    queryKey: ['t', slug, 'visits', tab, f],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ limit: '30' });
      if (tab === 'review') p.set('reviewStatus', 'pending');
      for (const [k, v] of Object.entries(f)) if (v) p.set(k, k === 'from' || k === 'to' ? new Date(`${v}T00:00:00`).toISOString() : v);
      if (f.to) p.set('to', new Date(new Date(`${f.to}T00:00:00`).getTime() + 86_400_000).toISOString());
      if (pageParam) p.set('cursor', pageParam);
      return api<{ items: Visit[]; nextCursor: string | null }>(`/t/${slug}/visits?${p.toString()}`);
    },
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const money = (v: Visit) => (v.eligibleAmountMinor !== null ? formatMillimes(v.eligibleAmountMinor, i18n.language, v.currency ?? d.tenant.currency) : v.amountMinor !== null ? formatMillimes(v.amountMinor, i18n.language, v.currency ?? d.tenant.currency) : '');

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('nav.visits')}</h1>
      {reviewer ? (
        <Tabs
          label={t('nav.visits')}
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'all', label: t('visits.all') },
            { id: 'review', label: t('review.tab') },
          ]}
        />
      ) : null}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Field id="vf-from" label={t('visits.from')}>
          <Input id="vf-from" type="date" value={f.from} onChange={(e) => set('from', e.target.value)} />
        </Field>
        <Field id="vf-to" label={t('visits.to')}>
          <Input id="vf-to" type="date" value={f.to} onChange={(e) => set('to', e.target.value)} />
        </Field>
        {(branches.data?.items.length ?? 0) > 1 ? (
          <Field id="vf-branch" label={t('visit.location')}>
            <Select id="vf-branch" value={f.branchId} onChange={(e) => set('branchId', e.target.value)}>
              <option value="">{t('visits.any')}</option>
              {branches.data!.items.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {members.data ? (
          <Field id="vf-member" label={t('visits.recordedBy')}>
            <Select id="vf-member" value={f.memberId} onChange={(e) => set('memberId', e.target.value)}>
              <option value="">{t('visits.any')}</option>
              {members.data.items.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {roster.data?.items.length ? (
          <Field id="vf-staff" label={t('visit.performer')}>
            <Select id="vf-staff" value={f.staffMemberId} onChange={(e) => set('staffMemberId', e.target.value)}>
              <option value="">{t('visits.any')}</option>
              {roster.data.items.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.displayName}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field id="vf-status" label={t('visits.status')}>
          <Select id="vf-status" value={f.status} onChange={(e) => set('status', e.target.value)}>
            <option value="">{t('visits.any')}</option>
            <option value="confirmed">{t('visits.confirmed')}</option>
            <option value="voided">{t('visits.voided')}</option>
          </Select>
        </Field>
      </div>
      {list.isPending ? <Skeleton className="h-48" /> : null}
      {list.isError ? (
        <Alert tone="danger">
          {errorMessage(t, list.error)}{' '}
          <button type="button" className="underline" onClick={() => void list.refetch()}>
            {t('common.retry')}
          </button>
        </Alert>
      ) : null}
      {list.isSuccess && !items.length ? <p className="text-neutral-500">{tab === 'review' ? t('review.empty') : t('visits.empty')}</p> : null}
      <ul className="flex flex-col divide-y divide-neutral-200 rounded-xl border border-neutral-200 dark:divide-neutral-700 dark:border-neutral-700">
        {items.map((v) => (
          <li key={v.id} className="flex flex-col gap-2 px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium">
                  {v.customer ? (
                    <Link className="underline" to={`/t/${slug}/customers/${v.customer.id}`}>
                      {v.customer.name ?? t('customers.anonymized')}
                    </Link>
                  ) : null}{' '}
                  {v.status === 'voided' ? <Badge tone="danger">{t(`visits.effect.${v.voidEffect}`)}</Badge> : null}
                  {v.reviewStatus === 'pending' ? <Badge tone="warning">{t('review.pending')}</Badge> : null}
                </p>
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  {formatDateTime(v.occurredAt, i18n.language)} · {v.services.map((s) => (s.quantity > 1 ? `${s.name} × ${s.quantity}` : s.name)).join(', ')}
                  {money(v) ? <span dir="ltr"> · {money(v)}</span> : null}
                  {v.branchName ? ` · ${v.branchName}` : ''}
                  {v.performerName ? ` · ${v.performerName}` : ''}
                </p>
                {v.reviewStatus === 'pending' ? (
                  <p className="text-sm">
                    {v.reviewFlags.map((fl) => t(`review.flags.${fl}`)).join(' · ')}
                    {v.amountSource === 'override' && v.suggestedEligibleAmountMinor !== null ? (
                      <span dir="ltr">
                        {' '}
                        · {t('review.suggestedVsDeclared', { suggested: formatMillimes(v.suggestedEligibleAmountMinor, i18n.language, v.currency ?? 'TND'), declared: money(v) })}
                      </span>
                    ) : null}
                    {v.amountOverrideReason ? ` · “${v.amountOverrideReason}”` : ''}
                    {v.recordedByName ? ` · ${v.recordedByName}` : ''}
                  </p>
                ) : null}
                {v.voidReason ? <p className="text-sm text-neutral-500">“{v.voidReason}”</p> : null}
              </div>
              <span className="font-mono" dir="ltr">
                {v.points > 0 ? `+${v.points}` : v.points}
              </span>
            </div>
            {v.status === 'confirmed' ? (
              <div className="flex flex-wrap gap-2">
                {v.reviewStatus === 'pending' && reviewer ? <ReviewActions visit={v} onVoid={() => setDialog({ kind: 'void', visit: v })} /> : null}
                {v.reviewStatus !== 'pending' && can(d, 'visits:void') ? (
                  <button type="button" className="inline-flex min-h-11 cursor-pointer items-center rounded-xl px-3 text-sm font-medium text-danger-600 transition hover:bg-danger-600/10 dark:text-red-400" onClick={() => setDialog({ kind: 'void', visit: v })}>
                    {t('void.submit')}
                  </button>
                ) : null}
                {v.eligibleAmountMinor !== null && can(d, 'loyalty:adjust') ? (
                  <Button variant="secondary" onClick={() => setDialog({ kind: 'refund', visit: v })}>
                    {t('refund.title')}
                  </Button>
                ) : null}
              </div>
            ) : null}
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
      {dialog?.kind === 'void' ? <VoidDialog visit={dialog.visit} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'refund' ? <PartialRefundDialog visit={dialog.visit} onClose={() => setDialog(null)} onVoidInstead={() => setDialog({ kind: 'void', visit: dialog.visit })} /> : null}
    </div>
  );
}
