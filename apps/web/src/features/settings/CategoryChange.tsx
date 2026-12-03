import { Alert, Button, Card, CategoryIcon, Field, Spinner } from '@lp/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, isApiError, newIdempotencyKey } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { formatDateTime } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { useCategories, useInvalidateTenant } from '../../lib/queries.js';
import { isCancelled, useReauth } from '../../lib/reauth.js';
import type { CategoryChangePreview, CategoryHistoryItem } from '../../lib/types.js';

function ImpactList({ title, items, empty }: { title: string; items: { key: string; label: string | null; serviceCount: number }[]; empty?: string }) {
  const { t } = useTranslation();
  if (!items.length && !empty) return null;
  return (
    <div>
      <h3 className="font-medium">{title}</h3>
      {items.length ? (
        <ul className="list-inside list-disc text-sm">
          {items.map((a) => (
            <li key={a.key}>
              {a.label ?? a.key} · {t('categoryChange.services', { count: a.serviceCount })}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-neutral-500">{empty}</p>
      )}
    </div>
  );
}

/** Impact preview (§14.6) and the confirmation: re-auth, Idempotency-Key, the previewHash. */
function Preview({ to, onDone, onCancel }: { to: string; onDone: () => void; onCancel: () => void }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const reauth = useReauth();
  const [reason, setReason] = useState('');
  const [stale, setStale] = useState(false);
  const key = useRef(newIdempotencyKey());
  const preview = useQuery({
    queryKey: ['t', d.tenant.slug, 'category-preview', to, i18n.language],
    queryFn: () => api<CategoryChangePreview>(`/t/${d.tenant.slug}/category-change/preview?to=${to}&locale=${i18n.language}`),
    staleTime: 0,
  });
  const confirm = useMutation({
    mutationFn: (p: CategoryChangePreview) =>
      reauth.run(() =>
        api(`/t/${d.tenant.slug}/category?locale=${i18n.language}`, {
          method: 'POST',
          headers: { 'Idempotency-Key': key.current },
          body: { categoryCode: to, previewHash: p.previewHash, ...(reason.trim() ? { reason: reason.trim() } : {}) },
        }),
      ),
    onSuccess: async () => {
      await invalidate();
      onDone();
    },
    onError: async (e) => {
      if (isApiError(e, 'CATEGORY_PREVIEW_STALE')) {
        // Something changed since the preview: show the new impact and confirm again with a new key.
        setStale(true);
        key.current = newIdempotencyKey();
        await preview.refetch();
      }
    },
  });

  if (preview.isPending) return <Spinner label={t('common.loading')} />;
  if (preview.isError) return <Alert tone="danger">{errorMessage(t, preview.error)}</Alert>;
  const p = preview.data;
  const blocked = p.capabilities.blocking.length > 0;
  return (
    <div className="flex flex-col gap-4">
      {reauth.dialog}
      <div className="flex flex-wrap items-center gap-3 text-lg">
        <CategoryIcon iconKey={p.from.iconKey} className="size-7" /> {p.from.name} →
        <CategoryIcon iconKey={p.to.iconKey} className="size-7 text-brand-600" /> <strong>{p.to.name}</strong>
      </div>
      {stale ? <Alert tone="warning">{t('categoryChange.stale')}</Alert> : null}
      <Alert tone="info">{t('categoryChange.unchanged', { count: p.services.count })}</Alert>
      <ImpactList title={t('categoryChange.hidden')} items={p.attributesHidden} empty={t('categoryChange.none')} />
      <ImpactList title={t('categoryChange.restored')} items={p.attributesRestored} />
      <ImpactList title={t('categoryChange.missing')} items={p.attributesMissing.filter((a) => a.required)} />
      {p.capabilities.gained.length || p.capabilities.lost.length ? (
        <p className="text-sm">
          {p.capabilities.gained.length ? t('categoryChange.gained', { list: p.capabilities.gained.join(', ') }) : null}{' '}
          {p.capabilities.lost.length ? t('categoryChange.lost', { list: p.capabilities.lost.join(', ') }) : null}
        </p>
      ) : null}
      <div>
        <h3 className="font-medium">{t('categoryChange.loyaltyTitle')}</h3>
        <p className="text-sm">
          {p.loyalty.summary
            ? t('categoryChange.loyaltyUnchanged', { required: p.loyalty.summary.requiredPoints, unit: p.loyalty.summary.unitLabelPlural, reward: p.loyalty.summary.rewardText, version: p.loyalty.summary.versionNo })
            : t('categoryChange.loyaltyNone')}
        </p>
      </div>
      {blocked ? <Alert tone="danger">{t('errors.CATEGORY_CHANGE_BLOCKED')}</Alert> : null}
      <Field id="cc-reason" label={t('categoryChange.reason')}>
        <textarea
          id="cc-reason"
          maxLength={500}
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="block w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 dark:border-neutral-600 dark:bg-neutral-900"
        />
      </Field>
      {confirm.isError && !isCancelled(confirm.error) && !isApiError(confirm.error, 'CATEGORY_PREVIEW_STALE') ? (
        <Alert tone="danger">{errorMessage(t, confirm.error)}</Alert>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button disabled={blocked || confirm.isPending || preview.isFetching} onClick={() => confirm.mutate(p)}>
          {t('categoryChange.confirm')}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}

/** B-17 "Business category": current category, change with impact preview, history (tenant:category). */
export function CategoryChange() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const categories = useCategories();
  const [target, setTarget] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const history = useQuery({
    queryKey: ['t', d.tenant.slug, 'category-history', i18n.language],
    queryFn: () => api<{ items: CategoryHistoryItem[] }>(`/t/${d.tenant.slug}/category-change/history?locale=${i18n.language}`),
  });
  const others = categories.data?.items.filter((c) => c.code !== d.category.code) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('categoryChange.title')}</h1>
      <Card className="flex items-center gap-3">
        <CategoryIcon iconKey={d.category.iconKey} className="size-8 text-brand-600" />
        <div>
          <p className="text-sm text-neutral-500">{t('categoryChange.current')}</p>
          <p className="font-semibold">{d.category.name}</p>
        </div>
      </Card>
      {changed ? <Alert tone="success">{t('categoryChange.done')}</Alert> : null}
      {target ? (
        <Card>
          <Preview
            to={target}
            onCancel={() => setTarget(null)}
            onDone={() => {
              setTarget(null);
              setChanged(true);
              void history.refetch();
            }}
          />
        </Card>
      ) : (
        <Card className="flex flex-col gap-3">
          <h2 className="font-semibold">{t('categoryChange.choose')}</h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('categoryChange.intro')}</p>
          {categories.isPending ? <Spinner label={t('common.loading')} /> : null}
          <div className="grid gap-2 sm:grid-cols-2">
            {others.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => {
                  setChanged(false);
                  setTarget(c.code);
                }}
                className="flex min-h-14 items-center gap-3 rounded-lg border border-neutral-200 px-3 text-start hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                <CategoryIcon iconKey={c.iconKey} className="size-6" />
                <span>{c.name}</span>
              </button>
            ))}
          </div>
        </Card>
      )}
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{t('categoryChange.history')}</h2>
        {history.data?.items.length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {history.data.items.map((h) => (
              <li key={h.id}>
                {formatDateTime(h.at, i18n.language)} · {h.from} → {h.to}
                {h.changedBy ? ` · ${h.changedBy}` : ''}
                {h.reason ? ` · “${h.reason}”` : ''}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">{t('categoryChange.noHistory')}</p>
        )}
      </section>
    </div>
  );
}
