import { Alert, Badge, Button, Card, Dialog, Field, Input, Skeleton } from '@lp/ui';
import { formatMillimes } from '@lp/contracts/money';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import type { TFunction } from 'i18next';
import { api, API_BASE, ApiError, isApiError, newIdempotencyKey } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { formatDate } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can, useInvalidateTenant, usePlans } from '../../lib/queries.js';
import { isCancelled, useReauth } from '../../lib/reauth.js';
import type { BillingView, InvoiceRow, PaymentRow, TransferInstructions } from '../../lib/types.js';
import { signupHint } from '../../lib/signup-hints.js';
import { billingActions, defaultPlanChoice, TRIAL_PLAN } from './plan.js';
import { invoiceReportState, readReportForm, tunisToday, type ReportFormErrors } from './report.js';

/** B-16 Subscription and invoices (`/t/:slug/billing`, billing:read; actions billing:manage). */
type Interval = 'month' | 'year';
const USAGE = ['customers', 'seats', 'branches', 'services'] as const;

export const billingKey = (slug: string) => ['t', slug, 'billing'] as const;
export const useBilling = (slug: string, refetchInterval?: number) =>
  useQuery({ queryKey: [...billingKey(slug), 'subscription'], queryFn: () => api<BillingView>(`/t/${slug}/billing/subscription`), ...(refetchInterval ? { refetchInterval } : {}) });

const money = (minor: number, locale: string, currency: string) => formatMillimes(minor, locale, currency);

/** Plain-language explanation of 409 DOWNGRADE_EXCEEDS_USAGE (§15.8), including the earning-model case. */
export function downgradeMessage(t: TFunction, err: unknown): string | null {
  if (!(err instanceof ApiError) || err.code !== 'DOWNGRADE_EXCEEDS_USAGE') return null;
  const b = err.body as { key?: string; limit?: number; current?: number | string; allowed?: string[] };
  if (b.key === 'earning_models') {
    return t('billing.downgrade.earning', {
      model: t(`earningModels.${String(b.current)}`),
      allowed: (b.allowed ?? []).map((m) => t(`earningModels.${m}`)).join(', '),
    });
  }
  return t('billing.downgrade.limit', { what: t(`billing.usage.${String(b.key).replace('_limit', '')}`), limit: b.limit, current: b.current });
}

function UsageBar({ label, current, limit }: { label: string; current: number; limit: number | null }) {
  const { t } = useTranslation();
  const pct = limit === null || limit === 0 ? 0 : Math.min(100, Math.round((current / limit) * 100));
  const over = limit !== null && current > limit;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span dir="ltr" className={over ? 'font-semibold text-danger-600' : ''}>
          {limit === null ? t('billing.usage.unlimited', { current }) : `${current} / ${limit}`}
        </span>
      </div>
      {limit !== null ? (
        <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={current} className="h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700">
          <div className={`h-full rounded-full ${over || pct >= 100 ? 'bg-danger-600' : pct >= 80 ? 'bg-warning-600' : 'bg-brand-600 dark:bg-brand-500'}`} style={{ width: `${Math.max(pct, current > 0 ? 2 : 0)}%` }} />
        </div>
      ) : null}
    </div>
  );
}

type ReportTarget = { invoiceId: string; number: string; amountDueMinor: number; currency: string };

/** "I've paid" (ADR 0022): the owner reports a bank transfer; the billing team confirms or rejects it. */
function ReportDialog({ target, onClose }: { target: ReportTarget; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const qc = useQueryClient();
  const today = tunisToday();
  const [f, setF] = useState({ reference: '', paidOn: today, amount: (target.amountDueMinor / 1000).toFixed(3) });
  const [errors, setErrors] = useState<ReportFormErrors>({});
  const send = useMutation({
    mutationFn: (body: { reference: string; paidOn: string; amountMinor: number }) => api(`/t/${d.tenant.slug}/billing/invoices/${target.invoiceId}/payment-reports`, { method: 'POST', body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: billingKey(d.tenant.slug) }),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = readReportForm(f, today);
    if (!r.ok) return setErrors(r.errors);
    setErrors({});
    send.mutate(r.body);
  };
  return (
    <Dialog title={t('billing.report.title', { number: target.number })} onClose={onClose}>
      {send.isSuccess ? (
        <div className="flex flex-col gap-3">
          <Alert tone="success">{t('billing.report.sent')}</Alert>
          <Button onClick={onClose}>{t('common.close')}</Button>
        </div>
      ) : (
        <form noValidate onSubmit={submit} className="flex flex-col gap-4">
          <p className="text-sm">{t('billing.report.intro')}</p>
          <Field id="rp-reference" label={t('billing.report.reference')} hint={t('billing.report.referenceHint', { number: target.number })} error={errors.reference ? t('billing.report.errors.reference') : undefined}>
            <Input id="rp-reference" dir="ltr" maxLength={60} value={f.reference} invalid={!!errors.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
          </Field>
          <Field id="rp-date" label={t('billing.report.paidOn')} error={errors.paidOn ? t(`billing.report.errors.${errors.paidOn}`) : undefined}>
            <Input id="rp-date" type="date" max={today} value={f.paidOn} invalid={!!errors.paidOn} onChange={(e) => setF({ ...f, paidOn: e.target.value })} />
          </Field>
          <Field id="rp-amount" label={t('billing.report.amount', { currency: target.currency })} hint={t('billing.report.amountHint', { amount: money(target.amountDueMinor, i18n.language, target.currency) })} error={errors.amount ? t('billing.report.errors.amount') : undefined}>
            <Input id="rp-amount" dir="ltr" inputMode="decimal" value={f.amount} invalid={!!errors.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          </Field>
          {send.isError ? <Alert tone="danger">{errorMessage(t, send.error)}</Alert> : null}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={send.isPending}>
              {t('billing.report.submit')}
            </Button>
            <Button type="button" variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** Pay an open invoice, or subscribe (trial, first purchase, reactivation): gateway or bank transfer. */
function PayDialog({ view, invoiceId, onClose, onReport, initial }: { view: BillingView; invoiceId: string | null; onClose: () => void; onReport: (target: ReportTarget) => void; initial?: { planCode: string; interval: Interval } | undefined }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const plans = usePlans();
  const qc = useQueryClient();
  const key = useRef(newIdempotencyKey());
  const [planCode, setPlanCode] = useState(initial?.planCode ?? defaultPlanChoice(view.plan?.code, signupHint('plan')));
  const [interval, setInterval] = useState<Interval>(initial?.interval ?? view.subscription?.interval ?? 'month');
  const [transfer, setTransfer] = useState<TransferInstructions | null>(null);
  const pay = useMutation({
    mutationFn: (method: 'gateway' | 'manual_transfer') =>
      api<{ redirectUrl?: string } & Partial<TransferInstructions>>(`/t/${d.tenant.slug}/billing/checkout`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key.current },
        body: { method, ...(invoiceId ? { invoiceId } : { planCode, interval }) },
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: billingKey(d.tenant.slug) });
      // The redirect never confirms anything: the return page polls the server (§15.6).
      if (r.redirectUrl) window.location.assign(r.redirectUrl);
      else setTransfer(r as TransferInstructions);
    },
  });
  const invoice = view.openInvoices.find((i) => i.id === invoiceId);
  return (
    <Dialog title={invoiceId ? t('billing.pay.title', { number: invoice?.number ?? '' }) : t('billing.subscribe.title')} onClose={onClose}>
      {transfer ? (
        <div className="flex flex-col gap-3">
          <p>{t('billing.transfer.intro')}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-neutral-500">{t('billing.transfer.amount')}</dt>
            <dd dir="ltr">{money(transfer.amountDueMinor, i18n.language, transfer.currency)}</dd>
            <dt className="text-neutral-500">{t('billing.transfer.reference')}</dt>
            <dd className="font-mono" dir="ltr">
              {transfer.reference}
            </dd>
            {transfer.bankDetails?.accountHolder ? (
              <>
                <dt className="text-neutral-500">{t('billing.transfer.holder')}</dt>
                <dd>{transfer.bankDetails.accountHolder}</dd>
              </>
            ) : null}
            {transfer.bankDetails?.bankName ? (
              <>
                <dt className="text-neutral-500">{t('billing.transfer.bank')}</dt>
                <dd>{transfer.bankDetails.bankName}</dd>
              </>
            ) : null}
            {transfer.bankDetails?.rib ? (
              <>
                <dt className="text-neutral-500">RIB</dt>
                <dd className="font-mono" dir="ltr">
                  {transfer.bankDetails.rib}
                </dd>
              </>
            ) : null}
          </dl>
          {!transfer.bankDetails?.rib ? <Alert tone="info">{t('billing.transfer.noBank')}</Alert> : null}
          <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('billing.transfer.after')}</p>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => onReport({ invoiceId: transfer.invoiceId, number: transfer.invoiceNumber, amountDueMinor: transfer.amountDueMinor, currency: transfer.currency })}>{t('billing.report.action')}</Button>
            <Button variant="secondary" onClick={onClose}>
              {t('common.close')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {invoice ? (
            <p>
              {t('billing.pay.amount')} <strong dir="ltr">{money(invoice.amountDueMinor, i18n.language, invoice.currency)}</strong>
            </p>
          ) : (
            <>
              <div role="radiogroup" aria-label={t('onboarding.plan.interval')} className="inline-flex w-fit rounded-lg border border-neutral-300 p-1">
                {(['month', 'year'] as const).map((i) => (
                  <button key={i} type="button" role="radio" aria-checked={interval === i} onClick={() => setInterval(i)} className={`min-h-10 rounded-md px-4 ${interval === i ? 'bg-brand-600 text-white' : ''}`}>
                    {t(`onboarding.plan.${i}`)}
                  </button>
                ))}
              </div>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 font-medium">{t('billing.subscribe.plan')}</legend>
                {plans.data?.items.map((p) => {
                  const price = interval === 'month' ? p.prices.month : p.prices.year;
                  if (!price) return null;
                  return (
                    <label key={p.code} className="flex min-h-12 items-center gap-3 rounded-lg border border-neutral-200 px-3 dark:border-neutral-700">
                      <input type="radio" name="plan" value={p.code} checked={planCode === p.code} onChange={() => setPlanCode(p.code)} />
                      <span className="flex-1">{p.name}</span>
                      <span dir="ltr" className="text-sm">
                        {money(price.amountMinor, i18n.language, price.currency)} {t(`onboarding.plan.per_${interval}`)}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
              <p className="text-sm text-neutral-500">{t('billing.subscribe.taxNote')}</p>
            </>
          )}
          {pay.isError ? <Alert tone="danger">{downgradeMessage(t, pay.error) ?? errorMessage(t, pay.error)}</Alert> : null}
          <div className="flex flex-wrap gap-3">
            {view.gatewayAvailable ? (
              <Button disabled={pay.isPending} onClick={() => pay.mutate('gateway')}>
                {t('billing.pay.online')}
              </Button>
            ) : null}
            <Button variant={view.gatewayAvailable ? 'secondary' : 'primary'} disabled={pay.isPending} onClick={() => pay.mutate('manual_transfer')}>
              {t('billing.pay.transfer')}
            </Button>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function ChangePlanDialog({ view, onClose }: { view: BillingView; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const plans = usePlans();
  const qc = useQueryClient();
  const [planCode, setPlanCode] = useState(view.plan?.code ?? 'starter');
  const [interval, setInterval] = useState<Interval>(view.subscription?.interval ?? 'month');
  const [done, setDone] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: () => api<{ effective: 'immediate' | 'on_payment' | 'period_end'; invoiceId?: string }>(`/t/${d.tenant.slug}/billing/change-plan`, { method: 'POST', body: { planCode, interval } }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: billingKey(d.tenant.slug) });
      await qc.invalidateQueries({ queryKey: ['t', d.tenant.slug] });
      setDone(t(`billing.change.${r.effective}`, { date: formatDate(view.subscription?.currentPeriodEnd, i18n.language) }));
    },
  });
  const downgrade = downgradeMessage(t, change.error);
  return (
    <Dialog title={t('billing.change.title')} onClose={onClose}>
      {done ? (
        <div className="flex flex-col gap-3">
          <Alert tone="success">{done}</Alert>
          <Button onClick={onClose}>{t('common.close')}</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div role="radiogroup" aria-label={t('onboarding.plan.interval')} className="inline-flex w-fit rounded-lg border border-neutral-300 p-1">
            {(['month', 'year'] as const).map((i) => (
              <button key={i} type="button" role="radio" aria-checked={interval === i} onClick={() => setInterval(i)} className={`min-h-10 rounded-md px-4 ${interval === i ? 'bg-brand-600 text-white' : ''}`}>
                {t(`onboarding.plan.${i}`)}
              </button>
            ))}
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-medium">{t('billing.subscribe.plan')}</legend>
            {plans.data?.items.map((p) => {
              const price = interval === 'month' ? p.prices.month : p.prices.year;
              if (!price) return null;
              const models = (p.entitlements.earning_models as string[] | undefined) ?? [];
              return (
                <label key={p.code} className="flex min-h-12 items-center gap-3 rounded-lg border border-neutral-200 px-3 py-2 dark:border-neutral-700">
                  <input type="radio" name="plan" value={p.code} checked={planCode === p.code} onChange={() => setPlanCode(p.code)} />
                  <span className="flex flex-1 flex-col">
                    <span>
                      {p.name} {view.plan?.code === p.code && view.subscription?.interval === interval ? <Badge>{t('billing.current')}</Badge> : null}
                    </span>
                    <span className="text-xs text-neutral-500">{t('entitlements.earning_models', { models: models.map((m) => t(`earningModels.${m}`)).join(', ') })}</span>
                  </span>
                  <span dir="ltr" className="text-sm">
                    {money(price.amountMinor, i18n.language, price.currency)} {t(`onboarding.plan.per_${interval}`)}
                  </span>
                </label>
              );
            })}
          </fieldset>
          <p className="text-sm text-neutral-500">{t('billing.change.rules')}</p>
          {downgrade ? (
            <Alert tone="warning">
              <p className="font-semibold">{t('billing.downgrade.title')}</p>
              <p>{downgrade}</p>
            </Alert>
          ) : change.isError ? (
            <Alert tone="danger">{errorMessage(t, change.error)}</Alert>
          ) : null}
          <div className="flex gap-3">
            <Button disabled={change.isPending} onClick={() => change.mutate()}>
              {t('common.confirm')}
            </Button>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function CancelControls({ view }: { view: BillingView }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const qc = useQueryClient();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const { run, dialog } = useReauth();
  const [confirming, setConfirming] = useState(false);
  const sub = view.subscription!;
  const act = useMutation({
    mutationFn: (what: 'cancel' | 'resume') => run(() => api(`/t/${d.tenant.slug}/billing/${what}`, { method: 'POST', body: {} })),
    onSuccess: async () => {
      setConfirming(false);
      await qc.invalidateQueries({ queryKey: billingKey(d.tenant.slug) });
      await invalidate();
    },
  });
  if (sub.status !== 'active') return null;
  return (
    <>
      {sub.cancelAtPeriodEnd ? (
        <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate('resume')}>
          {t('billing.resume')}
        </Button>
      ) : (
        <Button variant="secondary" onClick={() => setConfirming(true)}>
          {t('billing.cancel.action')}
        </Button>
      )}
      {act.isError && !isCancelled(act.error) ? <Alert tone="danger">{errorMessage(t, act.error)}</Alert> : null}
      {confirming ? (
        <Dialog title={t('billing.cancel.title')} onClose={() => setConfirming(false)}>
          <p>{t('billing.cancel.body', { date: formatDate(sub.currentPeriodEnd, i18n.language) })}</p>
          <div className="flex gap-3">
            <Button variant="danger" disabled={act.isPending} onClick={() => act.mutate('cancel')}>
              {t('billing.cancel.confirm')}
            </Button>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </Dialog>
      ) : null}
      {dialog}
    </>
  );
}

const statusTone = (s: string) => (s === 'paid' || s === 'succeeded' ? 'success' : s === 'issued' || s === 'pending' ? 'warning' : s === 'void' || s === 'failed' || s === 'uncollectible' ? 'danger' : 'neutral');

function InvoicesTable() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const list = useInfiniteQuery({
    queryKey: [...billingKey(d.tenant.slug), 'invoices'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<{ items: InvoiceRow[]; nextCursor: string | null }>(`/t/${d.tenant.slug}/billing/invoices?limit=25${pageParam ? `&cursor=${pageParam}` : ''}`),
    getNextPageParam: (l) => l.nextCursor,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{t('billing.invoices.title')}</h2>
      {list.isPending ? <Skeleton className="h-24" /> : null}
      {list.isError ? <Alert tone="danger">{errorMessage(t, list.error)}</Alert> : null}
      {list.isSuccess && !items.length ? <p className="text-neutral-500">{t('billing.invoices.empty')}</p> : null}
      {items.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-start text-neutral-500">
              <tr>
                <th className="px-3 py-2 first:ps-0 last:pe-0 text-start font-medium">{t('billing.invoices.number')}</th>
                <th className="px-3 py-2 first:ps-0 last:pe-0 text-start font-medium">{t('billing.invoices.date')}</th>
                <th className="px-3 py-2 first:ps-0 last:pe-0 text-start font-medium">{t('billing.invoices.what')}</th>
                <th className="px-3 py-2 first:ps-0 last:pe-0 text-end font-medium whitespace-nowrap">{t('billing.invoices.total')}</th>
                <th className="px-3 py-2 first:ps-0 last:pe-0 text-start font-medium">{t('billing.invoices.status')}</th>
                <th className="px-3 py-2 first:ps-0 last:pe-0" />
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
              {items.map((i) => (
                <tr key={i.id}>
                  <td className="px-3 py-2 first:ps-0 last:pe-0 font-mono" dir="ltr">
                    {i.number}
                  </td>
                  <td className="px-3 py-2 first:ps-0 last:pe-0">{formatDate(i.issuedAt, i18n.language)}</td>
                  <td className="px-3 py-2 first:ps-0 last:pe-0">
                    {i.documentType === 'credit_note' ? t('billing.invoices.creditNote', { number: i.correctsNumber ?? '' }) : t(`billing.kind.${i.kind}`, { plan: i.planName ?? '' })}
                    {i.periodStart && i.periodEnd ? <span className="block text-xs text-neutral-500">{`${formatDate(i.periodStart, i18n.language)} → ${formatDate(i.periodEnd, i18n.language)}`}</span> : null}
                    {i.specimen ? <span className="block text-xs text-neutral-500">{t('billing.invoices.specimen')}</span> : null}
                  </td>
                  <td className="px-3 py-2 first:ps-0 last:pe-0 text-end" dir="ltr">
                    {money(i.totalMinor, i18n.language, i.currency)}
                  </td>
                  <td className="px-3 py-2 first:ps-0 last:pe-0">
                    <Badge tone={statusTone(i.status)}>{t(`billing.invoiceStatus.${i.status}`)}</Badge>
                  </td>
                  <td className="px-3 py-2 first:ps-0 last:pe-0 text-end">
                    <a className="underline" href={`${API_BASE}/api/v1/t/${d.tenant.slug}/billing/invoices/${i.id}/pdf`} download>
                      {t('billing.invoices.pdf')}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {list.hasNextPage ? (
        <Button variant="secondary" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          {t('customers.more')}
        </Button>
      ) : null}
    </section>
  );
}

function PaymentsTable() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const list = useQuery({ queryKey: [...billingKey(d.tenant.slug), 'payments'], queryFn: () => api<{ items: PaymentRow[] }>(`/t/${d.tenant.slug}/billing/payments?limit=50`) });
  if (!list.data?.items.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{t('billing.payments.title')}</h2>
      <ul className="flex flex-col divide-y divide-neutral-200 rounded-xl border border-neutral-200 text-sm dark:divide-neutral-700 dark:border-neutral-700">
        {list.data.items.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
            <span>
              {formatDate(p.succeededAt ?? p.createdAt, i18n.language)} · {t(`billing.method.${p.method}`)} · <span className="font-mono" dir="ltr">{p.invoiceNumber}</span>
              {p.refundedMinor > 0 ? <span dir="ltr"> · {t('billing.payments.refunded', { amount: money(p.refundedMinor, i18n.language, p.currency) })}</span> : null}
            </span>
            <span className="flex items-center gap-2">
              <span dir="ltr">{money(p.amountMinor, i18n.language, p.currency)}</span>
              <Badge tone={statusTone(p.status)}>{t(`billing.paymentStatus.${p.status}`)}</Badge>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Billing() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const view = useBilling(d.tenant.slug);
  const manage = can(d, 'billing:manage');
  const [dialog, setDialog] = useState<{ kind: 'pay'; invoiceId: string | null } | { kind: 'change' } | { kind: 'report'; target: ReportTarget } | null>(null);
  // From the setup plan step (no trial available): `?plan=…&interval=…` opens the subscribe dialog once.
  const [params, setParams] = useSearchParams();
  const askedPlan = params.get('plan');
  const asked = askedPlan ? { planCode: askedPlan, interval: (params.get('interval') === 'year' ? 'year' : 'month') as Interval } : undefined;

  if (view.isPending) return <Skeleton className="h-64" />;
  if (view.isError) {
    return (
      <Alert tone="danger">
        {errorMessage(t, view.error)}{' '}
        <button type="button" className="underline" onClick={() => void view.refetch()}>
          {t('common.retry')}
        </button>
      </Alert>
    );
  }
  const v = view.data;
  const sub = v.subscription;
  const onTrialPlan = v.plan?.code === TRIAL_PLAN;
  const actions = billingActions(sub ? { status: sub.status, planCode: v.plan?.code, openInvoices: v.openInvoices.length } : null);
  const openAsked = asked !== undefined && manage && actions.choosePlan && dialog === null;
  const closeDialog = () => {
    setDialog(null);
    if (asked) setParams({}, { replace: true });
  };
  const periodLine = sub
    ? sub.status === 'trialing'
      ? t('billing.trialUntil', { date: formatDate(sub.trialEndsAt, i18n.language) })
      : sub.cancelAtPeriodEnd
        ? t('billing.endsOn', { date: formatDate(sub.currentPeriodEnd, i18n.language) })
        : sub.status === 'active'
          ? t('billing.renewsOn', { date: formatDate(sub.currentPeriodEnd, i18n.language) })
          : null
    : null;

  return (
    <div className="flex flex-col gap-6">
      {d.tenant.status === 'pending' ? (
        <Link to={`/t/${d.tenant.slug}/onboarding`} className="w-fit text-sm underline">
          {t('billing.backToSetup')}
        </Link>
      ) : null}
      <h1 className="text-2xl font-semibold">{t('billing.title')}</h1>
      {v.invoicesBlocked ? <Alert tone="info">{t('billing.blocked')}</Alert> : null}
      {v.tenantStatus === 'past_due' || v.tenantStatus === 'suspended' ? (
        <Alert tone={v.tenantStatus === 'past_due' ? 'warning' : 'danger'}>
          {t(`billing.banner.${v.tenantStatus}`, { date: formatDate(v.graceEndsAt, i18n.language) })}
        </Alert>
      ) : null}

      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-lg font-semibold">
              {onTrialPlan ? t('billing.trialPlan') : (v.plan?.name ?? t('billing.noPlan'))} {sub ? <Badge tone={sub.status === 'active' || sub.status === 'trialing' ? 'success' : 'warning'}>{t(`billing.subStatus.${sub.status}`)}</Badge> : null}
            </p>
            {sub && onTrialPlan ? (periodLine ? <p className="text-sm text-neutral-600 dark:text-neutral-400">{periodLine}</p> : null) : sub ? (
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                <span dir="ltr">{money(sub.priceMinor, i18n.language, sub.currency)}</span> {t(`onboarding.plan.per_${sub.interval}`)} · {t('billing.exclTax')}
                {periodLine ? ` · ${periodLine}` : ''}
              </p>
            ) : null}
            {sub?.pendingChange ? <p className="text-sm">{t('billing.pending', { plan: sub.pendingChange.planName, interval: t(`onboarding.plan.${sub.pendingChange.interval}`), date: formatDate(sub.currentPeriodEnd, i18n.language) })}</p> : null}
          </div>
          {manage ? (
            <div className="flex flex-wrap gap-2">
              {actions.choosePlan ? <Button onClick={() => setDialog({ kind: 'pay', invoiceId: null })}>{sub?.status === 'trialing' && !onTrialPlan ? t('billing.subscribe.now') : t('billing.subscribe.choose')}</Button> : null}
              {actions.changePlan ? (
                <Button variant="secondary" onClick={() => setDialog({ kind: 'change' })}>
                  {t('billing.change.action')}
                </Button>
              ) : null}
              {sub ? <CancelControls view={v} /> : null}
            </div>
          ) : null}
        </div>

        {v.openInvoices.map((i) => {
          const state = invoiceReportState(i.report);
          return (
            <div key={i.id} className="flex flex-col gap-2 rounded-lg p-3 ring-1 ring-warning-600">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  {t('billing.open', { number: i.number, date: formatDate(i.dueAt, i18n.language) })} <strong dir="ltr">{money(i.amountDueMinor, i18n.language, i.currency)}</strong>
                </span>
                {manage ? (
                  <span className="flex flex-wrap gap-2">
                    {state.canPay ? <Button onClick={() => setDialog({ kind: 'pay', invoiceId: i.id })}>{t('billing.pay.action')}</Button> : null}
                    {state.canReport ? (
                      <Button variant="secondary" onClick={() => setDialog({ kind: 'report', target: { invoiceId: i.id, number: i.number, amountDueMinor: i.amountDueMinor, currency: i.currency } })}>
                        {t('billing.report.action')}
                      </Button>
                    ) : null}
                  </span>
                ) : null}
              </div>
              {state.notice === 'waiting' && i.report ? (
                <Alert tone="info">{t('billing.report.waiting', { date: formatDate(i.report.paidOn, i18n.language), reference: i.report.reference })}</Alert>
              ) : null}
              {state.notice === 'checking' && i.report ? <Alert tone="info">{t('billing.report.checking', { reference: i.report.reference })}</Alert> : null}
              {state.notice === 'rejected' && i.report ? <Alert tone="warning">{t('billing.report.rejected', { reason: i.report.rejectReason ?? '' })}</Alert> : null}
            </div>
          );
        })}

        <div className="grid gap-4 sm:grid-cols-2">
          {USAGE.map((k) => (
            <UsageBar key={k} label={t(`billing.usage.${k}`)} current={v.usage[k].current} limit={v.usage[k].limit} />
          ))}
        </div>
        <p className="text-sm">
          {t('billing.models', { models: v.earningModels.allowed.map((m) => t(`earningModels.${m}`)).join(', ') || '—' })}
          {v.earningModels.inUse ? ` · ${t('billing.modelInUse', { model: t(`earningModels.${v.earningModels.inUse}`) })}` : ''}
        </p>
      </Card>

      <InvoicesTable />
      <PaymentsTable />

      {dialog?.kind === 'pay' || openAsked ? <PayDialog view={v} invoiceId={dialog?.kind === 'pay' ? dialog.invoiceId : null} initial={asked} onClose={closeDialog} onReport={(target) => setDialog({ kind: 'report', target })} /> : null}
      {dialog?.kind === 'report' ? <ReportDialog target={dialog.target} onClose={closeDialog} /> : null}
      {dialog?.kind === 'change' ? <ChangePlanDialog view={v} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

/** Return page after the gateway (§15.6): shows "processing" and polls the server; never trusts the redirect. */
export function BillingReturn() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const paymentId = new URLSearchParams(window.location.search).get('payment');
  const [startedAt] = useState(() => Date.now());
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const timedOut = Date.now() - startedAt > 120_000;
  const view = useBilling(d.tenant.slug, timedOut ? undefined : 3000);
  const payment = view.data?.recentPayments.find((p) => p.id === paymentId);
  const status = payment?.status ?? 'pending';
  const settled = status === 'succeeded' || status === 'failed' || status === 'needs_review';
  const announced = useRef(false);
  if (status === 'succeeded' && !announced.current) {
    announced.current = true;
    void invalidate();
  }
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('billing.return.title')}</h1>
      {!settled && !timedOut ? (
        <Alert tone="info">
          <span aria-live="polite">{t('billing.return.processing')}</span>
        </Alert>
      ) : null}
      {!settled && timedOut ? <Alert tone="warning">{t('billing.return.slow')}</Alert> : null}
      {status === 'succeeded' ? <Alert tone="success">{t('billing.return.success')}</Alert> : null}
      {status === 'failed' ? <Alert tone="danger">{t('billing.return.failed')}</Alert> : null}
      {status === 'needs_review' ? <Alert tone="warning">{t('billing.return.review')}</Alert> : null}
      <Link className="underline" to={`/t/${d.tenant.slug}/billing`}>
        {t('billing.return.back')}
      </Link>
      {isApiError(view.error, 'FORBIDDEN') ? <Alert tone="danger">{errorMessage(t, view.error)}</Alert> : null}
    </div>
  );
}
