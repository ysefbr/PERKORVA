import { Alert, Badge, Button, Card, CategoryIcon, Field, Input, Select, Skeleton, TableWrap, Tabs } from '@lp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { api, ApiError, cursorQuery, errorText } from '../lib/api.js';
import { date, dateTime, tnd } from '../lib/format.js';
import { can, REAUTH_CANCELLED, useMe, useReauth } from '../Shell.js';
import { loc, ReasonDialog } from './common.js';
import { statusTone } from './Subscriptions.js';

/** A-04 Tenant detail: tabs, reason-gated data, status, capabilities, support category change, purge request. */
type L = { fr: string; ar?: string; en?: string };
interface WalletDetail {
  providers: { provider: string; active: number; revoked: number; undelivered: number; devices: number }[];
  googleClass: { external_id: string; review_status: string | null; last_synced_at: string | null; last_error: string | null } | null;
  recentErrors: { provider: string; operation: string; outcome: string; httpStatus: number | null; error: string | null; at: string }[];
}

interface Detail {
  wallet: WalletDetail;
  id: string;
  name: string;
  slug: string;
  legalName: string | null;
  taxIdentifier: string | null;
  phone: string | null;
  contactEmail: string | null;
  billingEmail: string | null;
  status: string;
  statusChangedAt: string;
  trialEndsAt: string | null;
  archivedAt: string | null;
  purgedAt: string | null;
  onboardingStep: string;
  createdAt: string;
  category: { code: string; name: string; iconKey: string };
  owners: { userId: string; name: string; email: string; status: string }[];
  usage: Record<string, { current: number; limit: number | null }>;
  subscription: null | { status: string; planName: string; interval: string; priceMinor: number; currency: string; trialEndsAt: string | null; currentPeriodEnd: string; cancelAtPeriodEnd: boolean };
  invoices: { id: string; number: string; documentType: string; status: string; totalMinor: number; currency: string; issuedAt: string }[];
  capabilities: { effective: string[]; overrides: { capability: string; enabled: boolean; reason: string; updatedAt: string }[]; available: string[] };
  categoryHistory: { id: string; at: string; actorType: string; reason: string | null; from: string; to: string }[];
  statusHistory: { at: string; actorType: string; reason: string | null; from: string | null; to: string | null }[];
  loyalty: {
    status: string;
    activatedAt: string | null;
    currentVersionId: string | null;
    versions: { id: string; versionNo: number; earningModel: string; requiredPoints: number; rewardType: string; rewardName: L; unitLabelPlural: string; createdAt: string }[];
    rates: null | { visits: number; overrideRate: number; cooldownOverrideRate: number; reviewRate: number; largeAdjustments: number; writeOffs: number; flags: string[] };
  };
}

type Tab = 'overview' | 'loyalty' | 'billing' | 'capabilities' | 'history' | 'wallet' | 'data' | 'actions';
const pct = (r: number) => `${(r * 100).toFixed(1)} %`;

function DataTab({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState('');
  const [what, setWhat] = useState<'customers' | 'visits' | 'audit'>('customers');
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const data = useQuery({
    queryKey: ['tenant-data', id, what, confirmed],
    enabled: confirmed.length >= 10,
    queryFn: () => api<{ items: Record<string, unknown>[] }>(`/tenants/${id}/${what}${cursorQuery({ limit: '50' })}`, { headers: { 'X-Access-Reason': confirmed } }),
  });
  const reveal = useMutation({
    mutationFn: (cid: string) => api<{ phone: string }>(`/tenants/${id}/customers/${cid}/reveal-phone`, { method: 'POST', body: {}, headers: { 'X-Access-Reason': confirmed } }),
    onSuccess: (r, cid) => setRevealed((x) => ({ ...x, [cid]: r.phone })),
  });
  if (confirmed.length < 10) {
    return (
      <Card className="flex flex-col gap-3">
        <Alert tone="warning">{t('tenant.data.notice')}</Alert>
        <Field id="ar" label={t('tenant.data.reason')} hint={t('p10.reasonMin', { count: 10 })}>
          <Input id="ar" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div>
          <Button disabled={reason.trim().length < 10} onClick={() => setConfirmed(reason.trim())}>
            {t('tenant.data.open')}
          </Button>
        </div>
      </Card>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-neutral-500">{t('tenant.data.audited', { reason: confirmed })}</p>
      <Tabs label={t('tenant.tabs.data')} value={what} onChange={setWhat} tabs={(['customers', 'visits', 'audit'] as const).map((w) => ({ id: w, label: t(`tenant.data.${w}`) }))} />
      {data.isPending ? <Skeleton className="h-32" /> : null}
      {data.isError ? <Alert tone="danger">{errorText(t, data.error)}</Alert> : null}
      {reveal.isError ? <Alert tone="danger">{errorText(t, reveal.error)}</Alert> : null}
      <ul className="flex flex-col divide-y divide-neutral-200 text-sm dark:divide-neutral-700">
        {data.data?.items.map((r) => (
          <li key={String(r.id)} className="flex flex-wrap justify-between gap-2 py-2">
            {what === 'customers' ? (
              <>
                <span>
                  {String(r.firstName)} {r.lastName ? String(r.lastName) : ''} · <span className="font-mono">{String(r.memberCode)}</span> · {t(`customerStatus.${String(r.status)}`, { defaultValue: String(r.status) })}
                </span>
                <span className="flex items-center gap-2">
                  <span dir="ltr">{revealed[String(r.id)] ?? String(r.phoneMasked ?? '—')}</span>
                  {r.phoneMasked && !revealed[String(r.id)] ? (
                    <Button variant="secondary" onClick={() => reveal.mutate(String(r.id))}>
                      {t('tenant.data.reveal')}
                    </Button>
                  ) : null}
                </span>
              </>
            ) : what === 'visits' ? (
              <>
                <span>
                  {dateTime(String(r.occurredAt), i18n.language)} · {String(r.branchName)} · {String(r.status)}
                  {(r.reviewFlags as string[]).length ? ` · ${(r.reviewFlags as string[]).join(', ')}` : ''}
                </span>
                <span dir="ltr">
                  {r.points as number} pt{r.eligibleAmountMinor !== null ? ` · ${tnd(r.eligibleAmountMinor as number, i18n.language, String(r.currency ?? 'TND'))}` : ''}
                </span>
              </>
            ) : (
              <>
                <span>
                  {dateTime(String(r.at), i18n.language)} · {String(r.actorType)} · <span className="font-mono">{String(r.action)}</span>
                </span>
                <span className="text-neutral-500">{r.reason ? `“${String(r.reason)}”` : ''}</span>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Actions({ d }: { d: Detail }) {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const qc = useQueryClient();
  const { run, dialog } = useReauth();
  const [open, setOpen] = useState<'status' | 'category' | 'purge' | null>(null);
  const [target, setTarget] = useState('suspended');
  const [toCategory, setToCategory] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['tenant', d.id] });
  const cats = useQuery({ queryKey: ['categories-lite'], enabled: can(me, 'platform:categories'), queryFn: () => api<{ items: { code: string; name: L; status: string }[] }>('/categories') });
  const preview = useQuery({
    queryKey: ['cc-preview', d.id, toCategory],
    enabled: !!toCategory,
    queryFn: () => api<{ previewHash: string; attributesHidden: { key: string; serviceCount: number }[]; attributesMissing: { key: string; serviceCount: number }[]; capabilities: { gained: string[]; lost: string[]; blocking: string[] } }>(`/tenants/${d.id}/category-change/preview?to=${toCategory}&locale=${i18n.language}`),
  });
  const status = useMutation({ mutationFn: (reason: string) => run(() => api(`/tenants/${d.id}/status`, { method: 'POST', body: { status: target, reason } })), onSuccess: () => {
      setOpen(null);
      void refresh();
    } });
  const category = useMutation({ mutationFn: (reason: string) => run(() => api(`/tenants/${d.id}/category`, { method: 'POST', body: { categoryCode: toCategory, previewHash: preview.data!.previewHash, reason } })), onSuccess: () => {
      setOpen(null);
      void refresh();
    } });
  const purge = useMutation({ mutationFn: (reason: string) => api('/approvals', { method: 'POST', body: { action: 'tenant_purge', targetTenantId: d.id, reason } }), onSuccess: () => setOpen(null) });
  const err = (e: unknown) => (e && !(e instanceof ApiError && e.code === REAUTH_CANCELLED) ? errorText(t, e) : null);
  return (
    <div className="flex flex-col gap-4">
      {can(me, 'platform:tenants:status') ? (
        <Card className="flex flex-wrap items-end gap-3">
          <Field id="st" label={t('tenant.actions.status')} hint={t('tenant.actions.statusHint')}>
            <Select id="st" value={target} onChange={(e) => setTarget(e.target.value)}>
              {['suspended', 'cancelled', 'archived'].map((s) => (
                <option key={s} value={s}>
                  {t(`tenantStatus.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Button variant="danger" onClick={() => setOpen('status')}>
            {t('tenant.actions.apply')}
          </Button>
        </Card>
      ) : null}
      {can(me, 'platform:categories') ? (
        <Card className="flex flex-col gap-3">
          <Field id="cc" label={t('tenant.actions.category')} hint={t('tenant.actions.categoryHint')}>
            <Select id="cc" value={toCategory} onChange={(e) => setToCategory(e.target.value)}>
              <option value="">—</option>
              {cats.data?.items
                .filter((c) => c.code !== d.category.code)
                .map((c) => (
                  <option key={c.code} value={c.code}>
                    {loc(c.name, i18n.language)} {c.status !== 'active' ? `(${t(`catStatus.${c.status}`)})` : ''}
                  </option>
                ))}
            </Select>
          </Field>
          {preview.isError ? <Alert tone="danger">{errorText(t, preview.error)}</Alert> : null}
          {preview.data ? (
            <div className="text-sm">
              <p>{t('tenant.actions.hidden', { list: preview.data.attributesHidden.map((a) => `${a.key} (${a.serviceCount})`).join(', ') || '—' })}</p>
              <p>{t('tenant.actions.missing', { list: preview.data.attributesMissing.map((a) => `${a.key} (${a.serviceCount})`).join(', ') || '—' })}</p>
              <p>{t('tenant.actions.caps', { gained: preview.data.capabilities.gained.join(', ') || '—', lost: preview.data.capabilities.lost.join(', ') || '—' })}</p>
              <p className="text-neutral-500">{t('tenant.actions.loyaltyUnchanged')}</p>
              <Button className="mt-2" disabled={preview.data.capabilities.blocking.length > 0} onClick={() => setOpen('category')}>
                {t('tenant.actions.changeCategory')}
              </Button>
            </div>
          ) : null}
        </Card>
      ) : null}
      {can(me, 'platform:approvals') && d.status === 'archived' && !d.purgedAt ? (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm">{t('tenant.actions.purgeInfo', { date: date(d.archivedAt, i18n.language) })}</span>
          <Button variant="danger" onClick={() => setOpen('purge')}>
            {t('tenant.actions.requestPurge')}
          </Button>
        </Card>
      ) : null}
      {purge.isSuccess ? (
        <Alert tone="success">
          {t('tenant.actions.purgeRequested')}{' '}
          <Link className="underline" to="/approvals">
            {t('nav.approvals')}
          </Link>
        </Alert>
      ) : null}
      {open === 'status' ? <ReasonDialog title={t('tenant.actions.status')} body={t('tenant.actions.statusConfirm', { to: t(`tenantStatus.${target}`), name: d.name })} confirmLabel={t('common.confirm')} danger pending={status.isPending} error={err(status.error)} onConfirm={(r) => status.mutate(r)} onClose={() => setOpen(null)} /> : null}
      {open === 'category' ? <ReasonDialog title={t('tenant.actions.changeCategory')} confirmLabel={t('common.confirm')} pending={category.isPending} error={err(category.error)} onConfirm={(r) => category.mutate(r)} onClose={() => setOpen(null)} /> : null}
      {open === 'purge' ? <ReasonDialog title={t('tenant.actions.requestPurge')} body={t('tenant.actions.purgeBody')} min={10} confirmLabel={t('tenant.actions.requestPurge')} danger pending={purge.isPending} error={err(purge.error)} onConfirm={(r) => purge.mutate(r)} onClose={() => setOpen(null)} /> : null}
      {dialog}
    </div>
  );
}

function CapabilityRow({ d, capability }: { d: Detail; capability: string }) {
  const { t } = useTranslation();
  const me = useMe();
  const qc = useQueryClient();
  const { run, dialog } = useReauth();
  const [next, setNext] = useState<boolean | null | undefined>(undefined);
  const save = useMutation({ mutationFn: (reason: string) => run(() => api(`/tenants/${d.id}/capabilities/${capability}`, { method: 'PUT', body: { enabled: next, reason } })), onSuccess: () => {
      setNext(undefined);
      void qc.invalidateQueries({ queryKey: ['tenant', d.id] });
    } });
  const o = d.capabilities.overrides.find((x) => x.capability === capability);
  const on = d.capabilities.effective.includes(capability);
  return (
    <tr>
      <td className="py-2">{t(`capability.${capability}`)}</td>
      <td className="py-2">{on ? <Badge tone="success">{t('common.yes')}</Badge> : <Badge>{t('common.no')}</Badge>}</td>
      <td className="py-2 text-sm">{o ? `${o.enabled ? t('tenant.caps.forcedOn') : t('tenant.caps.forcedOff')} · “${o.reason}”` : t('tenant.caps.default')}</td>
      <td className="py-2 text-end">
        {can(me, 'platform:categories') ? (
          <span className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setNext(!on)}>
              {on ? t('tenant.caps.disable') : t('tenant.caps.enable')}
            </Button>
            {o ? (
              <Button variant="secondary" onClick={() => setNext(null)}>
                {t('tenant.caps.reset')}
              </Button>
            ) : null}
          </span>
        ) : null}
        {next !== undefined ? <ReasonDialog title={t(`capability.${capability}`)} body={t('tenant.caps.note')} confirmLabel={t('common.confirm')} pending={save.isPending} error={save.error && !(save.error instanceof ApiError && save.error.code === REAUTH_CANCELLED) ? errorText(t, save.error) : null} onConfirm={(r) => save.mutate(r)} onClose={() => setNext(undefined)} /> : null}
        {dialog}
      </td>
    </tr>
  );
}

/** A-04 Wallet health tab (§24): passes per provider, Google class state, recent errors. */
function WalletTab({ w }: { w: WalletDetail }) {
  const { t, i18n } = useTranslation();
  if (!w.providers.length) return <p className="text-sm text-neutral-500">{t('wallet.noPasses')}</p>;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Card>
        <TableWrap>
          <table className="w-full min-w-[28rem]">
          <thead>
            <tr className="text-neutral-500">
              {(['provider', 'active', 'revoked', 'undelivered', 'devices'] as const).map((k) => (
                <th key={k} className="py-1 text-start">
                  {t(`wallet.passes.${k}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {w.providers.map((p) => (
              <tr key={p.provider} className="border-t border-neutral-200 dark:border-neutral-700">
                <td className="py-1">{p.provider === 'apple' ? 'Apple Wallet' : 'Google Wallet'}</td>
                <td className="py-1">{p.active}</td>
                <td className="py-1">{p.revoked}</td>
                <td className="py-1">{p.undelivered}</td>
                <td className="py-1">{p.provider === 'apple' ? p.devices : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </TableWrap>
      </Card>
      {w.googleClass ? <p>{t('wallet.googleClass', { status: w.googleClass.review_status ?? '—', date: dateTime(w.googleClass.last_synced_at, i18n.language) })}</p> : null}
      {w.recentErrors.length ? (
        <Card>
          <h3 className="mb-2 font-semibold">{t('wallet.recentErrors')}</h3>
          {w.recentErrors.map((e, i) => (
            <p key={i}>
              {dateTime(e.at, i18n.language)} · {e.provider} · {e.operation} · {e.outcome}
              {e.httpStatus ? ` · ${e.httpStatus}` : ''}
              {e.error ? <span className="block text-xs text-danger-600">{e.error}</span> : null}
            </p>
          ))}
        </Card>
      ) : null}
    </div>
  );
}

export function TenantDetail() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation();
  const me = useMe();
  const [tab, setTab] = useState<Tab>('overview');
  const q = useQuery({ queryKey: ['tenant', id, i18n.language], queryFn: () => api<Detail>(`/tenants/${id}?locale=${i18n.language}`) });
  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.isError) return <Alert tone="danger">{errorText(t, q.error)}</Alert>;
  const d = q.data;
  const tabs: Tab[] = ['overview', 'loyalty', 'billing', 'capabilities', 'history', 'wallet', ...(can(me, 'platform:tenant_data:read') ? (['data'] as Tab[]) : []), 'actions'];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <CategoryIcon iconKey={d.category.iconKey} className="size-8 text-brand-600" />
        <div>
          <h1 className="text-2xl font-semibold">{d.name}</h1>
          <p className="text-sm text-neutral-500">
            /{d.slug} · {d.category.name} · <Badge tone={statusTone(d.status)}>{t(`tenantStatus.${d.status}`)}</Badge>
            {d.purgedAt ? ` · ${t('tenants.purged')}` : ''}
          </p>
        </div>
      </div>
      <Tabs label={d.name} value={tab} onChange={setTab} tabs={tabs.map((x) => ({ id: x, label: t(`tenant.tabs.${x}`) }))} />
      {tab === 'overview' ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="flex flex-col gap-1 text-sm">
            <p>{t('tenant.legal', { name: d.legalName ?? t('tenant.notGiven'), tax: d.taxIdentifier ?? t('tenant.notGiven') })}</p>
            <p>
              {t('tenant.phone', { value: '' })}
              <span dir="ltr">{d.phone ?? t('tenant.notGiven')}</span>
            </p>
            <p>{t('tenant.email', { value: d.contactEmail ?? d.billingEmail ?? t('tenant.notGiven') })}</p>
            <p>{t('tenant.created', { date: date(d.createdAt, i18n.language) })}</p>
            <p>{d.onboardingStep === 'done' ? t('tenant.setupDone') : t('tenant.setupAt', { step: t(`onboardingStep.${d.onboardingStep}`, { defaultValue: d.onboardingStep }) })}</p>
            <h3 className="mt-2 font-semibold">{t('tenant.owners')}</h3>
            {d.owners.map((o) => (
              <p key={o.userId}>
                {o.name} · {o.email} {o.status !== 'active' ? `(${o.status})` : ''}
              </p>
            ))}
          </Card>
          <Card className="flex flex-col gap-2 text-sm">
            <h3 className="font-semibold">
              {t('tenant.usage')}
              {d.subscription ? null : <span className="ms-2 text-xs font-normal text-neutral-500">({t('tenant.noPlan')})</span>}
            </h3>
            {/* "0 / 0" said nothing: without a plan only the count is shown (the heading says "no plan"); a zero allowance is named. */}
            {Object.entries(d.usage).map(([k, u]) => (
              <p key={k}>
                {t(`ent.${k}_limit`)}:{' '}
                {!d.subscription ? (
                  <span dir="ltr">{u.current}</span>
                ) : u.limit === 0 ? (
                  <span className="text-neutral-500">
                    <span dir="ltr">{u.current}</span> · {t('tenant.notIncluded')}
                  </span>
                ) : (
                  <span dir="ltr">
                    {u.current} / {u.limit ?? '∞'}
                  </span>
                )}
              </p>
            ))}
          </Card>
        </div>
      ) : null}
      {tab === 'loyalty' ? (
        <Card className="flex flex-col gap-3 text-sm">
          <p>
            {t('tenant.loyalty.status')}: <strong>{t(`programStatus.${d.loyalty.status}`)}</strong>
            {d.loyalty.activatedAt ? ` · ${date(d.loyalty.activatedAt, i18n.language)}` : ''}
          </p>
          {d.loyalty.rates ? (
            <p>
              {t('tenant.loyalty.rates', { visits: d.loyalty.rates.visits, override: pct(d.loyalty.rates.overrideRate), cooldown: pct(d.loyalty.rates.cooldownOverrideRate), review: pct(d.loyalty.rates.reviewRate), adj: d.loyalty.rates.largeAdjustments, wo: d.loyalty.rates.writeOffs })}{' '}
              {d.loyalty.rates.flags.map((f) => (
                <Badge key={f} tone="warning">
                  {t(`flags.${f}`)}
                </Badge>
              ))}
            </p>
          ) : (
            <p className="text-neutral-500">{t('tenant.loyalty.noActivity')}</p>
          )}
          <ul>
            {d.loyalty.versions.map((v) => (
              <li key={v.id}>
                <strong>v{v.versionNo}</strong> {v.id === d.loyalty.currentVersionId ? <Badge tone="brand">{t('tenant.loyalty.current')}</Badge> : null} · {t(`models.${v.earningModel}`)} · {v.requiredPoints} {v.unitLabelPlural} → {loc(v.rewardName, i18n.language)} · {date(v.createdAt, i18n.language)}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {tab === 'billing' ? (
        <Card className="flex flex-col gap-2 text-sm">
          {d.subscription ? (
            <p>
              {d.subscription.planName} · <Badge tone={statusTone(d.subscription.status)}>{t(`subStatus.${d.subscription.status}`)}</Badge> · <span dir="ltr">{tnd(d.subscription.priceMinor, i18n.language, d.subscription.currency)}</span> / {t(`interval.${d.subscription.interval}`)} ·{' '}
              {t('subs.until', { date: date(d.subscription.currentPeriodEnd, i18n.language) })}
              {d.subscription.cancelAtPeriodEnd ? ` · ${t('subs.cancelling')}` : ''}
            </p>
          ) : (
            <p>{t('tenant.noSubscription')}</p>
          )}
          {d.invoices.map((i) => (
            <p key={i.id}>
              <span className="font-mono" dir="ltr">
                {i.number}
              </span>{' '}
              · {date(i.issuedAt, i18n.language)} · <span dir="ltr">{tnd(i.totalMinor, i18n.language, i.currency)}</span> · {t(`invoiceStatus.${i.status}`)}
            </p>
          ))}
        </Card>
      ) : null}
      {tab === 'capabilities' ? (
        <TableWrap>
          <table className="w-full min-w-[32rem] text-sm">
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
              {d.capabilities.available.map((c) => (
                <CapabilityRow key={c} d={d} capability={c} />
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : null}
      {tab === 'history' ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="text-sm">
            <h3 className="mb-2 font-semibold">{t('tenant.statusHistory')}</h3>
            {d.statusHistory.map((s, i) => (
              <p key={i}>
                {dateTime(s.at, i18n.language)} · {s.from ? t(`tenantStatus.${s.from}`) : '—'} → {s.to ? t(`tenantStatus.${s.to}`) : '—'} · {s.actorType}
                {s.reason ? ` · “${s.reason}”` : ''}
              </p>
            ))}
          </Card>
          <Card className="text-sm">
            <h3 className="mb-2 font-semibold">{t('tenant.categoryHistory')}</h3>
            {d.categoryHistory.length ? (
              d.categoryHistory.map((h) => (
                <p key={h.id}>
                  {dateTime(h.at, i18n.language)} · {h.from} → {h.to} · {h.actorType}
                  {h.reason ? ` · “${h.reason}”` : ''}
                </p>
              ))
            ) : (
              <p className="text-neutral-500">—</p>
            )}
          </Card>
        </div>
      ) : null}
      {tab === 'wallet' ? <WalletTab w={d.wallet} /> : null}
      {tab === 'data' ? <DataTab id={d.id} /> : null}
      {tab === 'actions' ? <Actions d={d} /> : null}
    </div>
  );
}
