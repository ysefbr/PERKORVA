import { Alert, Badge, Button, Card, Dialog, Field, Input, Select, Skeleton, Tabs } from '@lp/ui';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, cursorQuery, errorText } from '../lib/api.js';
import { dateTime, fromMillimes, isoToLocal, localToIso, tnd, toMillimes } from '../lib/format.js';
import { REAUTH_CANCELLED, useReauth } from '../Shell.js';
import { statusTone } from './Subscriptions.js';

/** A-07 Payments (platform:billing): queues by status, manual payment form, refund wizard, raw events. */
interface Payment {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  method: string;
  provider: string | null;
  reference: string | null;
  amountMinor: number;
  refundedMinor: number;
  currency: string;
  status: string;
  failureReason: string | null;
  receivedAt: string | null;
  succeededAt: string | null;
  createdAt: string;
  tenant: { id: string; name: string; slug: string };
  refunds: { amountMinor: number; method: string; status: string; reason: string; createdAt: string; creditNoteNumber: string }[];
}
interface InvoiceHit {
  id: string;
  number: string;
  status: string;
  totalMinor: number;
  amountPaidMinor: number;
  currency: string;
  documentType: string;
  tenant: { name: string; slug: string };
}
interface PaymentEvent {
  id: string;
  provider: string;
  receivedAt: string;
  providerRef: string | null;
  verification: string;
  paymentId: string | null;
  tenantId: string | null;
  attempts: number;
  processedAt: string | null;
  error: string | null;
}

interface PaymentReport {
  id: string;
  status: 'waiting' | 'confirmed' | 'rejected';
  amountMinor: number;
  currency: string;
  paidOn: string;
  reference: string;
  reportedAt: string;
  reportedBy: string;
  rejectReason: string | null;
  tenant: { id: string; name: string; slug: string };
  invoice: { id: string; number: string; status: string; amountDueMinor: number };
}

type Tab = 'to_confirm' | 'needs_review' | 'pending' | 'failed' | 'succeeded' | 'refunds' | 'events';
const TABS: Tab[] = ['to_confirm', 'needs_review', 'pending', 'failed', 'succeeded', 'refunds', 'events'];
export const REPORTS_KEY = ['payment-reports'] as const;

/** Received date pre-filled from the owner's transfer date: noon in Tunis (UTC+1, no daylight saving). */
const noonTunis = (day: string) => isoToLocal(new Date(`${day}T12:00:00+01:00`).toISOString());

/** One owner-reported transfer (ADR 0022): confirm records the payment; reject tells the owner why. */
function ReportRow({ report, onDone }: { report: PaymentReport; onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<'confirm' | 'reject' | null>(null);
  const [f, setF] = useState({ amount: fromMillimes(report.amountMinor), receivedAt: noonTunis(report.paidOn), reference: report.reference, reason: '' });
  const amount = toMillimes(f.amount);
  const confirm = useMutation({
    mutationFn: () => api<{ result: string }>(`/payment-reports/${report.id}/confirm`, { method: 'POST', body: { amountMinor: amount, receivedAt: localToIso(f.receivedAt), reference: f.reference.trim() } }),
    onSuccess: onDone,
  });
  const reject = useMutation({ mutationFn: () => api(`/payment-reports/${report.id}/reject`, { method: 'POST', body: { reason: f.reason.trim() } }), onSuccess: onDone });
  const open = report.invoice.status === 'issued' || report.invoice.status === 'uncollectible';
  const error = confirm.error ?? reject.error;
  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong>{report.tenant.name}</strong> · <span className="font-mono" dir="ltr">{report.invoice.number}</span> <Badge tone={statusTone(report.invoice.status)}>{t(`invoiceStatus.${report.invoice.status}`)}</Badge> ·{' '}
          {t('payments.reports.due', { amount: tnd(report.invoice.amountDueMinor, i18n.language, report.currency) })}
        </span>
        <span className="flex items-center gap-2">
          <strong dir="ltr">{tnd(report.amountMinor, i18n.language, report.currency)}</strong>
          {mode === null && !confirm.isSuccess && !reject.isSuccess ? (
            <>
              <Button disabled={!open} onClick={() => setMode('confirm')}>
                {t('payments.reports.confirm')}
              </Button>
              <Button variant="secondary" onClick={() => setMode('reject')}>
                {t('payments.reports.reject')}
              </Button>
            </>
          ) : null}
        </span>
      </div>
      <p className="text-xs text-neutral-500">
        {t('payments.reports.line', { date: report.paidOn, reference: report.reference, by: report.reportedBy, at: dateTime(report.reportedAt, i18n.language) })}
      </p>
      {report.amountMinor !== report.invoice.amountDueMinor && open ? <Alert tone="warning">{t('payments.reports.amountDiffers')}</Alert> : null}
      {!open ? <Alert tone="warning">{t('payments.reports.notOpen')}</Alert> : null}
      {mode === 'confirm' && !confirm.isSuccess ? (
        <div className="flex flex-col gap-3 rounded-lg bg-neutral-50 p-3 dark:bg-neutral-900">
          <p className="text-sm">{t('payments.reports.confirmHint')}</p>
          <div className="grid gap-3 md:grid-cols-3">
            <Field id={`rc-amount-${report.id}`} label={t('payments.amount')}>
              <Input id={`rc-amount-${report.id}`} dir="ltr" inputMode="decimal" value={f.amount} invalid={amount === undefined} onChange={(e) => setF({ ...f, amount: e.target.value })} />
            </Field>
            <Field id={`rc-ref-${report.id}`} label={t('payments.reference')}>
              <Input id={`rc-ref-${report.id}`} dir="ltr" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
            </Field>
            <Field id={`rc-date-${report.id}`} label={t('payments.receivedAt')}>
              <Input id={`rc-date-${report.id}`} type="datetime-local" value={f.receivedAt} onChange={(e) => setF({ ...f, receivedAt: e.target.value })} />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button disabled={!amount || f.reference.trim().length < 3 || !f.receivedAt || confirm.isPending} onClick={() => confirm.mutate()}>
              {t('payments.reports.confirmSubmit')}
            </Button>
            <Button variant="secondary" onClick={() => setMode(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      ) : null}
      {mode === 'reject' && !reject.isSuccess ? (
        <div className="flex flex-col gap-3 rounded-lg bg-neutral-50 p-3 dark:bg-neutral-900">
          <Field id={`rr-reason-${report.id}`} label={t('payments.reports.reason')} hint={t('payments.reports.reasonHint')}>
            <Input id={`rr-reason-${report.id}`} value={f.reason} maxLength={500} onChange={(e) => setF({ ...f, reason: e.target.value })} />
          </Field>
          <div className="flex gap-2">
            <Button disabled={f.reason.trim().length < 5 || reject.isPending} onClick={() => reject.mutate()}>
              {t('payments.reports.rejectSubmit')}
            </Button>
            <Button variant="secondary" onClick={() => setMode(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      ) : null}
      {error ? <Alert tone="danger">{errorText(t, error)}</Alert> : null}
      {confirm.isSuccess ? <Alert tone={confirm.data.result === 'activated' ? 'success' : 'warning'}>{t(`payments.manual.result.${confirm.data.result}`, { defaultValue: confirm.data.result })}</Alert> : null}
      {reject.isSuccess ? <Alert tone="info">{t('payments.reports.rejected')}</Alert> : null}
    </li>
  );
}

function PaymentReports() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: [...REPORTS_KEY, 'waiting'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<{ items: PaymentReport[]; nextCursor: string | null }>(`/payment-reports${cursorQuery({ status: 'waiting', cursor: pageParam, limit: '50' })}`),
    getNextPageParam: (l) => l.nextCursor,
  });
  // Rows stay on screen after a decision (showing its result) until the list is refetched.
  const done = () => {
    void qc.invalidateQueries({ queryKey: [...REPORTS_KEY, 'summary'] });
    void qc.invalidateQueries({ queryKey: ['payments'] });
  };
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <>
      <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('payments.reports.intro')}</p>
      {list.isPending ? <Skeleton className="h-40" /> : null}
      {list.isError ? <Alert tone="danger">{errorText(t, list.error)}</Alert> : null}
      {list.isSuccess && !items.length ? <p className="text-neutral-500">{t('payments.reports.empty')}</p> : null}
      <ul className="flex flex-col divide-y divide-neutral-200 rounded-xl border border-neutral-200 text-sm dark:divide-neutral-700 dark:border-neutral-700">
        {items.map((r) => (
          <ReportRow key={r.id} report={r} onDone={done} />
        ))}
      </ul>
      {list.hasNextPage ? (
        <Button variant="secondary" onClick={() => void list.fetchNextPage()}>
          {t('common.more')}
        </Button>
      ) : null}
    </>
  );
}

function ManualPayment({ onDone }: { onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const [number, setNumber] = useState('');
  const [invoice, setInvoice] = useState<InvoiceHit | null>(null);
  const [f, setF] = useState({ amount: '', method: 'manual_transfer', reference: '', receivedAt: isoToLocal(new Date().toISOString()) });
  const lookup = useMutation({
    mutationFn: () => api<{ items: InvoiceHit[] }>(`/invoices${cursorQuery({ q: number.trim(), documentType: 'invoice', limit: '5' })}`),
    onSuccess: (r) => {
      const hit = r.items.find((i) => i.number === number.trim()) ?? r.items[0] ?? null;
      setInvoice(hit);
      if (hit) setF((x) => ({ ...x, amount: fromMillimes(hit.totalMinor - hit.amountPaidMinor) }));
    },
  });
  const amount = toMillimes(f.amount);
  const record = useMutation({
    mutationFn: () => api<{ result: string }>('/payments/manual', { method: 'POST', body: { invoiceId: invoice!.id, amountMinor: amount, method: f.method, reference: f.reference.trim(), receivedAt: localToIso(f.receivedAt) } }),
    onSuccess: onDone,
  });
  const open = invoice && (invoice.status === 'issued' || invoice.status === 'uncollectible');
  return (
    <Card className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">{t('payments.manual.title')}</h2>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          lookup.mutate();
        }}
      >
        <Field id="mp-number" label={t('payments.manual.invoice')} hint={t('payments.manual.invoiceHint')}>
          <Input id="mp-number" dir="ltr" value={number} onChange={(e) => setNumber(e.target.value)} />
        </Field>
        <Button type="submit" variant="secondary" disabled={!number.trim() || lookup.isPending}>
          {t('common.search')}
        </Button>
      </form>
      {lookup.isSuccess && !invoice ? <Alert tone="warning">{t('payments.manual.notFound')}</Alert> : null}
      {invoice ? (
        <p className="text-sm">
          <strong dir="ltr">{invoice.number}</strong> · {invoice.tenant.name} · <Badge tone={statusTone(invoice.status)}>{t(`invoiceStatus.${invoice.status}`)}</Badge> ·{' '}
          {t('payments.manual.due', { amount: tnd(invoice.totalMinor - invoice.amountPaidMinor, i18n.language, invoice.currency) })}
        </p>
      ) : null}
      {invoice && !open ? <Alert tone="warning">{t('errors.INVOICE_NOT_OPEN')}</Alert> : null}
      {open ? (
        <>
          <div className="grid gap-3 md:grid-cols-4">
            <Field id="mp-amount" label={t('payments.amount')}>
              <Input id="mp-amount" dir="ltr" inputMode="decimal" value={f.amount} invalid={amount === undefined} onChange={(e) => setF({ ...f, amount: e.target.value })} />
            </Field>
            <Field id="mp-method" label={t('payments.method')}>
              <Select id="mp-method" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
                {['manual_transfer', 'manual_cash', 'manual_cheque'].map((m) => (
                  <option key={m} value={m}>
                    {t(`method.${m}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="mp-ref" label={t('payments.reference')} hint={t('payments.referenceHint')}>
              <Input id="mp-ref" dir="ltr" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
            </Field>
            <Field id="mp-date" label={t('payments.receivedAt')}>
              <Input id="mp-date" type="datetime-local" value={f.receivedAt} onChange={(e) => setF({ ...f, receivedAt: e.target.value })} />
            </Field>
          </div>
          {amount !== undefined && amount !== null && amount !== invoice.totalMinor - invoice.amountPaidMinor ? <Alert tone="warning">{t('payments.manual.mismatch')}</Alert> : null}
          {record.isError ? <Alert tone="danger">{errorText(t, record.error)}</Alert> : null}
          {record.isSuccess ? <Alert tone={record.data.result === 'activated' ? 'success' : 'warning'}>{t(`payments.manual.result.${record.data.result}`)}</Alert> : null}
          <div>
            <Button disabled={!amount || f.reference.trim().length < 3 || !f.receivedAt || record.isPending || record.isSuccess} onClick={() => record.mutate()}>
              {t('payments.manual.submit')}
            </Button>
          </div>
        </>
      ) : null}
    </Card>
  );
}

function RefundWizard({ payment, onClose }: { payment: Payment; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const { run, dialog } = useReauth();
  const max = payment.amountMinor - payment.refundedMinor;
  const [step, setStep] = useState<1 | 2>(1);
  const [f, setF] = useState({ amount: fromMillimes(max), method: payment.method === 'gateway' ? 'provider' : 'manual_transfer', reason: '' });
  const amount = toMillimes(f.amount);
  const refund = useMutation({
    mutationFn: () => run(() => api<{ creditNoteNumber: string }>(`/payments/${payment.id}/refund`, { method: 'POST', body: { amountMinor: amount, method: f.method, reason: f.reason.trim() } })),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['payments'] });
      await qc.invalidateQueries({ queryKey: ['invoices'] });
    },
  });
  const valid = typeof amount === 'number' && amount > 0 && amount <= max && f.reason.trim().length >= 5;
  return (
    <Dialog title={t('payments.refund.title', { number: payment.invoiceNumber })} onClose={onClose}>
      {refund.isSuccess ? (
        <div className="flex flex-col gap-3">
          <Alert tone="success">{t('payments.refund.done', { number: refund.data.creditNoteNumber })}</Alert>
          <Button onClick={onClose}>{t('common.close')}</Button>
        </div>
      ) : step === 1 ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm">{t('payments.refund.max', { amount: tnd(max, i18n.language, payment.currency) })}</p>
          <Field id="rf-amount" label={t('payments.amount')}>
            <Input id="rf-amount" dir="ltr" inputMode="decimal" value={f.amount} invalid={amount === undefined || (typeof amount === 'number' && amount > max)} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          </Field>
          <Field id="rf-method" label={t('payments.method')}>
            <Select id="rf-method" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
              {payment.method === 'gateway' ? <option value="provider">{t('method.provider')}</option> : null}
              <option value="manual_transfer">{t('method.manual_transfer')}</option>
              <option value="manual_cash">{t('method.manual_cash')}</option>
            </Select>
          </Field>
          <Field id="rf-reason" label={t('common.reason')} hint={t('common.reasonHint')}>
            <Input id="rf-reason" maxLength={500} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
          </Field>
          <p className="text-sm text-neutral-500">{t('payments.refund.note')}</p>
          <div className="flex gap-3">
            <Button disabled={!valid} onClick={() => setStep(2)}>
              {t('common.next')}
            </Button>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p>{t('payments.refund.confirm', { amount: tnd(amount ?? 0, i18n.language, payment.currency), business: payment.tenant.name, method: t(`method.${f.method}`) })}</p>
          {refund.isError && !(refund.error instanceof ApiError && refund.error.code === REAUTH_CANCELLED) ? <Alert tone="danger">{errorText(t, refund.error)}</Alert> : null}
          <div className="flex gap-3">
            <Button variant="danger" disabled={refund.isPending} onClick={() => refund.mutate()}>
              {t('payments.refund.submit')}
            </Button>
            <Button variant="secondary" onClick={() => setStep(1)}>
              {t('common.back')}
            </Button>
          </div>
        </div>
      )}
      {dialog}
    </Dialog>
  );
}

function Events() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [verification, setVerification] = useState('');
  const events = useQuery({ queryKey: ['payment-events', verification], queryFn: () => api<{ items: PaymentEvent[] }>(`/payment-events${cursorQuery({ verification, limit: '100' })}`) });
  const reprocess = useMutation({ mutationFn: (id: string) => api(`/payment-events/${id}/reprocess`, { method: 'POST', body: {} }), onSuccess: () => qc.invalidateQueries({ queryKey: ['payment-events'] }) });
  return (
    <div className="flex flex-col gap-3">
      <Field id="ev-v" label={t('events.verification')}>
        <Select id="ev-v" className="w-48" value={verification} onChange={(e) => setVerification(e.target.value)}>
          <option value="">{t('common.any')}</option>
          {['pending', 'verified', 'rejected', 'unmatched'].map((v) => (
            <option key={v} value={v}>
              {t(`events.status.${v}`)}
            </option>
          ))}
        </Select>
      </Field>
      {reprocess.isError ? <Alert tone="danger">{errorText(t, reprocess.error)}</Alert> : null}
      {reprocess.isSuccess ? <Alert tone="success">{t('events.queued')}</Alert> : null}
      {events.isPending ? <Skeleton className="h-32" /> : null}
      {events.data && !events.data.items.length ? <p className="text-neutral-500">{t('common.empty')}</p> : null}
      <ul className="flex flex-col divide-y divide-neutral-200 rounded-xl border border-neutral-200 text-sm dark:divide-neutral-700 dark:border-neutral-700">
        {events.data?.items.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
            <span>
              {dateTime(e.receivedAt, i18n.language)} · {e.provider} · <span className="font-mono" dir="ltr">{e.providerRef ?? '—'}</span> · {t('events.attempts', { count: e.attempts })}
              {e.error ? <span className="block text-xs text-danger-600">{e.error}</span> : null}
            </span>
            <span className="flex items-center gap-2">
              <Badge tone={statusTone(e.verification)}>{t(`events.status.${e.verification}`)}</Badge>
              {e.verification !== 'verified' ? (
                <Button variant="secondary" disabled={reprocess.isPending} onClick={() => reprocess.mutate(e.id)}>
                  {t('events.reprocess')}
                </Button>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Payments() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('to_confirm');
  const [manual, setManual] = useState(false);
  const [refunding, setRefunding] = useState<Payment | null>(null);
  const statuses = tab === 'refunds' ? ['partially_refunded', 'refunded'] : [tab];
  const list = useInfiniteQuery({
    queryKey: ['payments', tab],
    enabled: tab !== 'events' && tab !== 'to_confirm',
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      // One request per status for the refunds tab (two statuses); others use one status.
      const pages = await Promise.all(statuses.map((s) => api<{ items: Payment[]; nextCursor: string | null }>(`/payments${cursorQuery({ status: s, cursor: pageParam, limit: '50' })}`)));
      return { items: pages.flatMap((p) => p.items).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), nextCursor: statuses.length === 1 ? (pages[0]?.nextCursor ?? null) : null };
    },
    getNextPageParam: (l) => l.nextCursor,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t('nav.payments')}</h1>
        {!manual ? <Button onClick={() => setManual(true)}>{t('payments.manual.open')}</Button> : null}
      </div>
      {manual ? (
        <ManualPayment
          onDone={() => {
            void qc.invalidateQueries({ queryKey: ['payments'] });
          }}
        />
      ) : null}
      <Tabs label={t('nav.payments')} value={tab} onChange={setTab} tabs={TABS.map((id) => ({ id, label: t(`payments.tabs.${id}`) }))} />
      {tab === 'to_confirm' ? (
        <PaymentReports />
      ) : tab === 'events' ? (
        <Events />
      ) : (
        <>
          {list.isPending ? <Skeleton className="h-40" /> : null}
          {list.isError ? <Alert tone="danger">{errorText(t, list.error)}</Alert> : null}
          {list.isSuccess && !items.length ? <p className="text-neutral-500">{t('common.empty')}</p> : null}
          <ul className="flex flex-col divide-y divide-neutral-200 rounded-xl border border-neutral-200 text-sm dark:divide-neutral-700 dark:border-neutral-700">
            {items.map((p) => (
              <li key={p.id} className="flex flex-col gap-1 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>{p.tenant.name}</strong> · <span className="font-mono" dir="ltr">{p.invoiceNumber}</span> · {t(`method.${p.method}`)}
                    {p.reference ? (
                      <span dir="ltr">
                        {' '}
                        · {p.reference}
                      </span>
                    ) : null}{' '}
                    · {dateTime(p.succeededAt ?? p.receivedAt ?? p.createdAt, i18n.language)}
                  </span>
                  <span className="flex items-center gap-2">
                    <span dir="ltr">{tnd(p.amountMinor, i18n.language, p.currency)}</span>
                    <Badge tone={statusTone(p.status)}>{t(`paymentStatus.${p.status}`)}</Badge>
                    {p.status === 'succeeded' || p.status === 'partially_refunded' ? (
                      <Button variant="secondary" onClick={() => setRefunding(p)}>
                        {t('payments.refund.action')}
                      </Button>
                    ) : null}
                  </span>
                </div>
                {p.failureReason ? <p className="text-xs text-neutral-500">{p.failureReason}</p> : null}
                {p.refunds.map((r) => (
                  <p key={r.creditNoteNumber} className="text-xs text-neutral-500">
                    {t('payments.refund.line', { amount: tnd(r.amountMinor, i18n.language, p.currency), number: r.creditNoteNumber, reason: r.reason })}
                  </p>
                ))}
              </li>
            ))}
          </ul>
          {list.hasNextPage ? (
            <Button variant="secondary" onClick={() => void list.fetchNextPage()}>
              {t('common.more')}
            </Button>
          ) : null}
        </>
      )}
      {refunding ? <RefundWizard payment={refunding} onClose={() => setRefunding(null)} /> : null}
    </div>
  );
}
