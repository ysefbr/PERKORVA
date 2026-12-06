import { Alert, Badge, Button, Card, Dialog, Field, Input, Select, Skeleton, TableWrap } from '@lp/ui';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, cursorQuery, errorText, PLATFORM_BASE } from '../lib/api.js';
import { date, fromMillimes, tnd, toMillimes } from '../lib/format.js';
import { statusTone } from './Subscriptions.js';

/** A-08 Invoices and credit notes (platform:billing): list, PDF, void (number kept), credit note. */
interface InvoiceRow {
  id: string;
  number: string;
  documentType: 'invoice' | 'credit_note';
  kind: string;
  specimen: boolean;
  status: string;
  currency: string;
  totalMinor: number;
  amountPaidMinor: number;
  amountCreditedMinor: number;
  stampDutyMinor: number;
  issuedAt: string;
  dueAt: string | null;
  voidReason: string | null;
  correctsNumber: string | null;
  planName: string | null;
  tenant: { id: string; name: string; slug: string };
}
interface InvoiceDetail extends InvoiceRow {
  subtotalMinor: number;
  taxMinor: number;
  lines: { lineNo: number; kind: string; description: string; quantity: number; unitPriceMinor: number; taxRateBp: number; taxMinor: number; lineTotalMinor: number }[];
  payments: { id: string; method: string; status: string; amountMinor: number; reference: string | null; succeededAt: string | null }[];
  creditNotes: { id: string; number: string; totalMinor: number; issuedAt: string }[];
}

function Detail({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const inv = useQuery({ queryKey: ['invoice', id], queryFn: () => api<InvoiceDetail>(`/invoices/${id}`) });
  const [action, setAction] = useState<'void' | 'credit' | null>(null);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const millimes = toMillimes(amount);
  const done = async () => {
    setAction(null);
    setReason('');
    await qc.invalidateQueries({ queryKey: ['invoices'] });
    await qc.invalidateQueries({ queryKey: ['invoice', id] });
  };
  const voidIt = useMutation({ mutationFn: () => api(`/invoices/${id}/void`, { method: 'POST', body: { reason: reason.trim() } }), onSuccess: done });
  const credit = useMutation({ mutationFn: () => api<{ number: string }>('/credit-notes', { method: 'POST', body: { invoiceId: id, amountMinor: millimes, reason: reason.trim() } }), onSuccess: done });
  if (inv.isPending) return <Skeleton className="h-48" />;
  if (inv.isError) return <Alert tone="danger">{errorText(t, inv.error)}</Alert>;
  const d = inv.data;
  const money = (m: number) => tnd(m, i18n.language, d.currency);
  const creditable = d.amountCreditedMinor === 0 ? d.totalMinor : d.totalMinor - d.stampDutyMinor - d.amountCreditedMinor;
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" dir="ltr">
            {d.number}
          </h2>
          <p className="text-sm">
            {d.tenant.name} · <Badge tone={statusTone(d.status)}>{t(`invoiceStatus.${d.status}`)}</Badge> · {t('invoices.issued', { date: date(d.issuedAt, i18n.language) })}
            {d.specimen ? ` · ${t('invoices.specimen')}` : ''}
          </p>
          {d.voidReason ? <p className="text-sm">“{d.voidReason}”</p> : null}
          {d.correctsNumber ? <p className="text-sm">{t('invoices.corrects', { number: d.correctsNumber })}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="inline-flex min-h-12 items-center rounded-lg px-4 font-medium ring-1 ring-current/20" href={`${PLATFORM_BASE}/invoices/${d.id}/pdf`} download>
            PDF
          </a>
          {d.documentType === 'invoice' && (d.status === 'issued' || d.status === 'uncollectible') && d.amountPaidMinor === 0 ? (
            <Button variant="danger" onClick={() => setAction('void')}>
              {t('invoices.void')}
            </Button>
          ) : null}
          {d.documentType === 'invoice' && d.status === 'paid' && creditable > 0 ? (
            <Button
              variant="secondary"
              onClick={() => {
                setAmount(fromMillimes(creditable));
                setAction('credit');
              }}
            >
              {t('invoices.creditNote')}
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onClose}>
            {t('common.close')}
          </Button>
        </div>
      </div>
      <TableWrap>
        <table className="w-full min-w-[26rem] text-sm">
          <thead className="text-neutral-500">
            <tr>
              <th className="py-1 text-start font-medium">{t('invoices.line')}</th>
              <th className="py-1 text-end font-medium">{t('invoices.qty')}</th>
              <th className="py-1 text-end font-medium">{t('invoices.unit')}</th>
              <th className="py-1 text-end font-medium">{t('invoices.vat')}</th>
              <th className="py-1 text-end font-medium">{t('invoices.lineTotal')}</th>
            </tr>
          </thead>
          <tbody>
            {d.lines.map((l) => (
              <tr key={l.lineNo}>
                <td className="py-1">{l.description}</td>
                <td className="py-1 text-end">{l.quantity}</td>
                <td className="py-1 text-end" dir="ltr">
                  {money(l.unitPriceMinor)}
                </td>
                <td className="py-1 text-end" dir="ltr">
                  {(l.taxRateBp / 100).toString()} % · {money(l.taxMinor)}
                </td>
                <td className="py-1 text-end" dir="ltr">
                  {money(l.lineTotalMinor)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <dl className="ms-auto grid grid-cols-[auto_auto] gap-x-6 text-sm">
        <dt>{t('invoices.subtotal')}</dt>
        <dd className="text-end" dir="ltr">
          {money(d.subtotalMinor)}
        </dd>
        <dt>{t('invoices.vat')}</dt>
        <dd className="text-end" dir="ltr">
          {money(d.taxMinor)}
        </dd>
        <dt>{t('invoices.stamp')}</dt>
        <dd className="text-end" dir="ltr">
          {money(d.stampDutyMinor)}
        </dd>
        <dt className="font-semibold">{t('invoices.total')}</dt>
        <dd className="text-end font-semibold" dir="ltr">
          {money(d.totalMinor)}
        </dd>
        <dt>{t('invoices.paid')}</dt>
        <dd className="text-end" dir="ltr">
          {money(d.amountPaidMinor)}
        </dd>
        <dt>{t('invoices.credited')}</dt>
        <dd className="text-end" dir="ltr">
          {money(d.amountCreditedMinor)}
        </dd>
      </dl>
      {d.payments.length ? (
        <section className="text-sm">
          <h3 className="font-semibold">{t('nav.payments')}</h3>
          {d.payments.map((p) => (
            <p key={p.id}>
              {t(`method.${p.method}`)} · <span dir="ltr">{money(p.amountMinor)}</span> · {t(`paymentStatus.${p.status}`)}
              {p.reference ? ` · ${p.reference}` : ''}
            </p>
          ))}
        </section>
      ) : null}
      {d.creditNotes.length ? (
        <section className="text-sm">
          <h3 className="font-semibold">{t('invoices.creditNotes')}</h3>
          {d.creditNotes.map((c) => (
            <p key={c.id}>
              <span dir="ltr">{c.number}</span> · {date(c.issuedAt, i18n.language)} · <span dir="ltr">{money(c.totalMinor)}</span>
            </p>
          ))}
        </section>
      ) : null}
      {action ? (
        <Dialog title={action === 'void' ? t('invoices.voidTitle', { number: d.number }) : t('invoices.creditTitle', { number: d.number })} onClose={() => setAction(null)}>
          <div className="flex flex-col gap-4">
            <p className="text-sm">{action === 'void' ? t('invoices.voidBody') : t('invoices.creditBody', { max: money(creditable) })}</p>
            {action === 'credit' ? (
              <Field id="cn-amount" label={t('payments.amount')}>
                <Input id="cn-amount" dir="ltr" inputMode="decimal" value={amount} invalid={millimes === undefined} onChange={(e) => setAmount(e.target.value)} />
              </Field>
            ) : null}
            <Field id="inv-reason" label={t('common.reason')} hint={t('common.reasonHint')}>
              <Input id="inv-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            {voidIt.isError ? <Alert tone="danger">{errorText(t, voidIt.error)}</Alert> : null}
            {credit.isError ? <Alert tone="danger">{errorText(t, credit.error)}</Alert> : null}
            <div className="flex gap-3">
              <Button
                variant="danger"
                disabled={reason.trim().length < 5 || voidIt.isPending || credit.isPending || (action === 'credit' && !millimes)}
                onClick={() => (action === 'void' ? voidIt.mutate() : credit.mutate())}
              >
                {action === 'void' ? t('invoices.void') : t('invoices.creditNote')}
              </Button>
              <Button variant="secondary" onClick={() => setAction(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </div>
        </Dialog>
      ) : null}
    </Card>
  );
}

export function Invoices() {
  const { t, i18n } = useTranslation();
  const [f, setF] = useState({ q: '', status: '', documentType: '' });
  const [selected, setSelected] = useState<string | null>(null);
  const list = useInfiniteQuery({
    queryKey: ['invoices', f],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<{ items: InvoiceRow[]; nextCursor: string | null }>(`/invoices${cursorQuery({ ...f, cursor: pageParam, limit: '50' })}`),
    getNextPageParam: (l) => l.nextCursor,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('nav.invoices')}</h1>
      {selected ? <Detail id={selected} onClose={() => setSelected(null)} /> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="iq" label={t('common.search')}>
          <Input id="iq" value={f.q} placeholder={t('invoices.searchHint')} onChange={(e) => setF({ ...f, q: e.target.value })} />
        </Field>
        <Field id="is" label={t('common.status')}>
          <Select id="is" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="">{t('common.any')}</option>
            {['issued', 'paid', 'void', 'uncollectible'].map((s) => (
              <option key={s} value={s}>
                {t(`invoiceStatus.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="it" label={t('invoices.type')}>
          <Select id="it" value={f.documentType} onChange={(e) => setF({ ...f, documentType: e.target.value })}>
            <option value="">{t('common.any')}</option>
            <option value="invoice">{t('invoices.typeInvoice')}</option>
            <option value="credit_note">{t('invoices.typeCredit')}</option>
          </Select>
        </Field>
      </div>
      {list.isPending ? <Skeleton className="h-40" /> : null}
      {list.isError ? <Alert tone="danger">{errorText(t, list.error)}</Alert> : null}
      {list.isSuccess && !items.length ? <p className="text-neutral-500">{t('common.empty')}</p> : null}
      {items.length ? (
        <TableWrap>
          <table className="w-full min-w-[34rem] text-sm">
            <thead className="text-neutral-500">
              <tr>
                <th className="py-2 text-start font-medium">{t('invoices.number')}</th>
                <th className="py-2 text-start font-medium">{t('subs.business')}</th>
                <th className="py-2 text-start font-medium">{t('invoices.date')}</th>
                <th className="py-2 text-end font-medium">{t('invoices.total')}</th>
                <th className="py-2 text-start font-medium">{t('common.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
              {items.map((i) => (
                <tr key={i.id}>
                  <td className="py-2 font-mono" dir="ltr">
                    <button type="button" className="underline" onClick={() => setSelected(i.id)}>
                      {i.number}
                    </button>
                  </td>
                  <td className="py-2">{i.tenant.name}</td>
                  <td className="py-2">{date(i.issuedAt, i18n.language)}</td>
                  <td className="py-2 text-end" dir="ltr">
                    {tnd(i.totalMinor, i18n.language, i.currency)}
                  </td>
                  <td className="py-2">
                    <Badge tone={statusTone(i.status)}>{t(`invoiceStatus.${i.status}`)}</Badge>
                    {i.documentType === 'credit_note' ? <span className="ms-1 text-xs">{t('invoices.typeCredit')}</span> : null}
                  </td>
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
