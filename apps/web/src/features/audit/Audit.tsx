import { Alert, Button, Field, Input, Select, Skeleton } from '@lp/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { formatDateTime } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can, useMembers } from '../../lib/queries.js';
import type { AuditItem } from '../../lib/types.js';

/**
 * B-18 Audit history (`/t/:slug/audit`, audit:read): filters and a plain-language timeline. Each
 * action has a sentence; unknown actions fall back to their code. Details expand to the raw diff.
 */
const GROUPS = ['visit', 'reward', 'loyalty', 'customer', 'member', 'invitation', 'service', 'branch', 'tenant', 'subscription', 'billing', 'security'] as const;

export function Audit() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const members = useMembers(slug, can(d, 'staff:read'));
  const [f, setF] = useState({ action: '', actorId: '', from: '', to: '' });
  const list = useInfiniteQuery({
    queryKey: ['t', slug, 'audit', f],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ limit: '50' });
      if (f.action) p.set('action', f.action);
      if (f.actorId) p.set('actorId', f.actorId);
      if (f.from) p.set('from', new Date(`${f.from}T00:00:00`).toISOString());
      if (f.to) p.set('to', new Date(new Date(`${f.to}T00:00:00`).getTime() + 86_400_000).toISOString());
      if (pageParam) p.set('cursor', pageParam);
      return api<{ items: AuditItem[]; nextCursor: string | null }>(`/t/${slug}/audit?${p.toString()}`);
    },
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const who = (a: AuditItem) => (a.actorType === 'user' ? (a.actorName ?? t('audit.someone')) : t(`audit.actor.${a.actorType}`));

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('nav.audit')}</h1>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field id="af-group" label={t('audit.group')}>
          <Select id="af-group" value={f.action} onChange={(e) => set('action', e.target.value)}>
            <option value="">{t('visits.any')}</option>
            {GROUPS.map((g) => (
              <option key={g} value={g}>
                {t(`audit.groups.${g}`)}
              </option>
            ))}
          </Select>
        </Field>
        {members.data ? (
          <Field id="af-actor" label={t('audit.actorLabel')}>
            <Select id="af-actor" value={f.actorId} onChange={(e) => set('actorId', e.target.value)}>
              <option value="">{t('visits.any')}</option>
              {members.data.items.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field id="af-from" label={t('visits.from')}>
          <Input id="af-from" type="date" value={f.from} onChange={(e) => set('from', e.target.value)} />
        </Field>
        <Field id="af-to" label={t('visits.to')}>
          <Input id="af-to" type="date" value={f.to} onChange={(e) => set('to', e.target.value)} />
        </Field>
      </div>
      {list.isPending ? <Skeleton className="h-48" /> : null}
      {list.isError ? <Alert tone="danger">{errorMessage(t, list.error)}</Alert> : null}
      {list.isSuccess && !items.length ? <p className="text-neutral-500">{t('audit.empty')}</p> : null}
      <ol className="flex flex-col gap-3">
        {items.map((a) => (
          <li key={a.id} className="rounded-lg border border-neutral-200 px-4 py-3 dark:border-neutral-700">
            <p className="text-sm text-neutral-500">{formatDateTime(a.at, i18n.language)}</p>
            <p>
              <strong>{who(a)}</strong> {t(`audit.actions.${a.action.replace(/\./g, '_')}`, { defaultValue: a.action })}
              {a.targetName && a.targetType === 'customer' && a.targetId ? (
                <>
                  {' · '}
                  <Link className="underline" to={`/t/${slug}/customers/${a.targetId}`}>
                    {a.targetName}
                  </Link>
                </>
              ) : null}
            </p>
            {a.reason ? <p className="text-sm">“{a.reason}”</p> : null}
            {Object.keys(a.metadata).length ? (
              <details className="mt-1 text-sm">
                <summary className="cursor-pointer text-neutral-600 dark:text-neutral-400">{t('audit.details')}</summary>
                <pre className="mt-1 overflow-x-auto rounded bg-neutral-100 p-2 text-xs dark:bg-neutral-800" dir="ltr">
                  {JSON.stringify(a.metadata, null, 2)}
                </pre>
              </details>
            ) : null}
          </li>
        ))}
      </ol>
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
