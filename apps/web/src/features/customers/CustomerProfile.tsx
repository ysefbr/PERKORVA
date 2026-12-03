import { LOCALES } from '@lp/contracts';
import { Alert, Badge, Button, Card, Checkbox, Dialog, Field, Input, Select, Spinner } from '@lp/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { api, isApiError, newIdempotencyKey } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can, useBranches, useInvalidateTenant } from '../../lib/queries.js';
import { isCancelled, useReauth } from '../../lib/reauth.js';
import type { ConsentEvent, Customer, CustomerDetails, Handoff } from '../../lib/types.js';
import { HandoffPanel } from './Handoff.js';
import { LoyaltyTabs } from './LoyaltyTabs.js';
import { CustomerWallet } from './CustomerWallet.js';
import { VisitSheet } from '../visits/VisitSheet.js';
import { AdjustDialog } from '../visits/VisitDialogs.js';
import { ConsentFields } from './RegisterCustomer.js';

const LOCALE_NAMES = { fr: 'Français', ar: 'العربية', en: 'English' } as const;
const fullName = (c: { firstName: string; lastName: string | null }) => [c.firstName, c.lastName].filter(Boolean).join(' ');

function EditCustomer({ customer, onDone }: { customer: Customer; onDone: () => void }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const branches = useBranches(d.tenant.slug);
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const [v, setV] = useState({
    firstName: customer.firstName,
    lastName: customer.lastName ?? '',
    phone: customer.phone ?? '',
    email: customer.email ?? '',
    homeBranchId: customer.homeBranchId ?? '',
    preferredLocale: customer.preferredLocale ?? '',
    consent: { granted: customer.marketingConsent.granted, channels: customer.marketingConsent.channels },
  });
  const set = (patch: Partial<typeof v>) => setV((x) => ({ ...x, ...patch }));
  const save = useMutation({
    mutationFn: () => {
      // Only the changed fields: the audit diff then shows exactly what staff changed.
      const body: Record<string, unknown> = {};
      const str = (s: string) => s.trim() || null;
      if (v.firstName.trim() !== customer.firstName) body.firstName = v.firstName.trim();
      if (str(v.lastName) !== customer.lastName) body.lastName = str(v.lastName);
      if (str(v.phone) !== customer.phone) body.phone = str(v.phone);
      if (str(v.email) !== customer.email) body.email = str(v.email);
      if ((v.homeBranchId || null) !== customer.homeBranchId) body.homeBranchId = v.homeBranchId || null;
      if ((v.preferredLocale || null) !== customer.preferredLocale) body.preferredLocale = v.preferredLocale || null;
      const c = customer.marketingConsent;
      if (v.consent.granted !== c.granted || v.consent.channels.join() !== c.channels.join()) body.marketingConsent = v.consent;
      return Object.keys(body).length ? api(`/t/${d.tenant.slug}/customers/${customer.id}`, { method: 'PATCH', body }) : Promise.resolve(null);
    },
    onSuccess: async () => {
      await invalidate();
      onDone();
    },
  });
  const activeBranches = branches.data?.items.filter((b) => b.status === 'active') ?? [];
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (v.firstName.trim()) save.mutate();
      }}
    >
      {save.isError ? <Alert tone="danger">{errorMessage(t, save.error)}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="e-first" label={t('customers.firstName')}>
          <Input id="e-first" maxLength={60} value={v.firstName} onChange={(e) => set({ firstName: e.target.value })} />
        </Field>
        <Field id="e-last" label={t('customers.lastName')}>
          <Input id="e-last" maxLength={60} value={v.lastName} onChange={(e) => set({ lastName: e.target.value })} />
        </Field>
        <Field id="e-phone" label={t('fields.phone')}>
          <Input id="e-phone" type="tel" dir="ltr" value={v.phone} onChange={(e) => set({ phone: e.target.value })} />
        </Field>
        <Field id="e-email" label={t('fields.email')}>
          <Input id="e-email" type="email" dir="ltr" value={v.email} onChange={(e) => set({ email: e.target.value })} />
        </Field>
        {activeBranches.length > 1 ? (
          <Field id="e-branch" label={t('customers.homeLocation')}>
            <Select id="e-branch" value={v.homeBranchId} onChange={(e) => set({ homeBranchId: e.target.value })}>
              <option value="">—</option>
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field id="e-locale" label={t('customers.language')}>
          <Select id="e-locale" value={v.preferredLocale} onChange={(e) => set({ preferredLocale: e.target.value })}>
            <option value="">—</option>
            {LOCALES.map((l) => (
              <option key={l} value={l}>
                {LOCALE_NAMES[l]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <ConsentFields granted={v.consent.granted} channels={v.consent.channels} onChange={(granted, channels) => set({ consent: { granted, channels } })} />
      <div className="flex gap-3">
        <Button type="submit" disabled={save.isPending}>
          {t('common.save')}
        </Button>
        <Button variant="secondary" onClick={onDone}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}

/** "New QR / card link": reason → new credentials (IK) → handoff QR for a new card link. */
function RotateDialog({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const key = useRef(newIdempotencyKey());
  const [kinds, setKinds] = useState<('qr' | 'card_link')[]>(['qr', 'card_link']);
  const [reason, setReason] = useState('');
  const rotate = useMutation({
    mutationFn: () =>
      api<Handoff>(`/t/${d.tenant.slug}/customers/${customer.id}/credentials/rotate`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key.current },
        body: { kinds, reason: reason.trim() },
      }),
    onSuccess: () => invalidate(),
  });
  const toggle = (k: 'qr' | 'card_link', on: boolean) => setKinds(on ? [...kinds, k] : kinds.filter((x) => x !== k));
  return (
    <Dialog title={t('customers.rotate.title')} onClose={onClose}>
      {rotate.isSuccess ? (
        rotate.data.cardLinkUrl ? (
          <HandoffPanel handoff={rotate.data} name={customer.firstName} after={<Button onClick={onClose}>{t('common.close')}</Button>} />
        ) : (
          <>
            <Alert tone="success">{t('customers.rotate.qrDone')}</Alert>
            <Button onClick={onClose}>{t('common.close')}</Button>
          </>
        )
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (kinds.length && reason.trim().length >= 3) rotate.mutate();
          }}
        >
          <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('customers.rotate.body')}</p>
          {rotate.isError ? <Alert tone="danger">{errorMessage(t, rotate.error)}</Alert> : null}
          <Checkbox label={t('customers.rotate.qr')} checked={kinds.includes('qr')} onChange={(e) => toggle('qr', e.target.checked)} />
          <Checkbox label={t('customers.rotate.cardLink')} checked={kinds.includes('card_link')} onChange={(e) => toggle('card_link', e.target.checked)} />
          <Field id="rot-reason" label={t('customers.reason')} hint={t('customers.reasonHint')}>
            <Input id="rot-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="flex gap-3">
            <Button type="submit" disabled={!kinds.length || reason.trim().length < 3 || rotate.isPending}>
              {t('customers.rotate.submit')}
            </Button>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function ReasonDialog({ title, body, required, onSubmit, onClose, pending, error }: { title: string; body: string; required: boolean; onSubmit: (reason: string) => void; onClose: () => void; pending: boolean; error: unknown }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const ok = required ? reason.trim().length >= 3 : reason.trim().length === 0 || reason.trim().length >= 3;
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) onSubmit(reason.trim());
        }}
      >
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{body}</p>
        {error ? <Alert tone="danger">{errorMessage(t, error)}</Alert> : null}
        <Field id="rs-reason" label={t('customers.reason')} hint={t('customers.reasonHint')}>
          <Input id="rs-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div className="flex gap-3">
          <Button type="submit" disabled={!ok || pending}>
            {t('common.confirm')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Anonymize: owner only, re-auth, type the first name to confirm (§13.6). Irreversible. */
function AnonymizeDialog({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const reauth = useReauth();
  const [typed, setTyped] = useState('');
  const run = useMutation({
    mutationFn: () => reauth.run(() => api(`/t/${d.tenant.slug}/customers/${customer.id}/anonymize`, { method: 'POST', body: { confirmFirstName: typed.trim() } })),
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  });
  return (
    <Dialog title={t('customers.anonymize.title')} onClose={onClose}>
      {reauth.dialog}
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim()) run.mutate();
        }}
      >
        <Alert tone="warning">{t('customers.anonymize.body')}</Alert>
        {run.isError && !isCancelled(run.error) ? (
          <Alert tone="danger">{isApiError(run.error, 'CONFIRMATION_MISMATCH') ? t('customers.anonymize.mismatch') : errorMessage(t, run.error)}</Alert>
        ) : null}
        <Field id="an-name" label={t('customers.anonymize.type', { name: customer.firstName })}>
          <Input id="an-name" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </Field>
        <div className="flex gap-3">
          <Button type="submit" variant="danger" disabled={!typed.trim() || run.isPending}>
            {t('customers.anonymize.submit')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** B-07 Customer profile (`/t/:slug/customers/:id`, customers:read; actions per permission). */
export function CustomerProfile() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const branches = useBranches(slug);
  const invalidate = useInvalidateTenant(slug);
  const [sheet, setSheet] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [mode, setMode] = useState<'view' | 'edit' | 'rotate' | 'deactivate' | 'reactivate' | 'anonymize'>('view');
  const details = useQuery({ queryKey: ['t', slug, 'customer', id], queryFn: () => api<CustomerDetails>(`/t/${slug}/customers/${id}`) });
  const consent = useQuery({ queryKey: ['t', slug, 'customer', id, 'consent'], queryFn: () => api<{ items: ConsentEvent[] }>(`/t/${slug}/customers/${id}/consent-history`) });
  const status = useMutation({
    mutationFn: ({ action, reason }: { action: 'deactivate' | 'reactivate'; reason: string }) =>
      api(`/t/${slug}/customers/${id}/${action}`, { method: 'POST', body: reason ? { reason } : {} }),
    onSuccess: async () => {
      await invalidate();
      setMode('view');
    },
  });

  if (details.isPending) return <Spinner label={t('common.loading')} />;
  if (details.isError) {
    return (
      <Alert tone="danger">
        {errorMessage(t, details.error)}{' '}
        <Link className="underline" to={`/t/${slug}/customers`}>
          {t('customers.title')}
        </Link>
      </Alert>
    );
  }
  const c = details.data.customer;
  const creds = details.data.credentials;
  const anonymized = c.status === 'anonymized';
  const home = branches.data?.items.find((b) => b.id === c.homeBranchId)?.name;

  return (
    <div className="flex flex-col gap-4">
      <Link to={`/t/${slug}/customers`} className="text-sm underline">
        ← {t('customers.title')}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">
          {anonymized ? t('customers.anonymized') : fullName(c)}{' '}
          <Badge tone={c.status === 'active' ? 'success' : 'danger'}>{t(`customers.status.${c.status}`)}</Badge>
        </h1>
        <p className="text-sm">
          {t('customers.memberCode')} <span className="font-mono font-semibold">{c.memberCode}</span>
        </p>
      </div>

      {mode === 'edit' ? (
        <Card>
          <EditCustomer customer={c} onDone={() => setMode('view')} />
        </Card>
      ) : (
        <Card className="grid gap-2 sm:grid-cols-2">
          <p>
            <span className="text-neutral-500">{t('fields.phone')}:</span> <span dir="ltr">{c.phone ?? '—'}</span>
          </p>
          <p>
            <span className="text-neutral-500">{t('fields.email')}:</span> <span dir="ltr">{c.email ?? '—'}</span>
          </p>
          {home ? (
            <p>
              <span className="text-neutral-500">{t('customers.homeLocation')}:</span> {home}
            </p>
          ) : null}
          <p>
            <span className="text-neutral-500">{t('customers.since')}:</span> {formatDate(c.createdAt, i18n.language)}
          </p>
          <p>
            <span className="text-neutral-500">{t('customers.language')}:</span> {c.preferredLocale ? LOCALE_NAMES[c.preferredLocale] : '—'}
          </p>
          <p>
            <span className="text-neutral-500">{t('customers.consent.title')}:</span>{' '}
            {c.marketingConsent.granted ? c.marketingConsent.channels.map((ch) => t(`customers.consent.${ch}`)).join(', ') || t('common.yes') : t('common.no')}
          </p>
          {c.deactivationReason ? (
            <p className="sm:col-span-2">
              <span className="text-neutral-500">{t('customers.deactivatedBecause')}:</span> {c.deactivationReason}
            </p>
          ) : null}
        </Card>
      )}

      {!anonymized && mode === 'view' ? (
        <div className="flex flex-wrap gap-2">
          {c.status === 'active' && can(d, 'visits:create') ? <Button onClick={() => setSheet(true)}>{t('visit.record')}</Button> : null}
          {c.status === 'active' && can(d, 'loyalty:adjust') ? (
            <Button variant="secondary" onClick={() => setAdjusting(true)}>
              {t('adjust.title')}
            </Button>
          ) : null}
          {c.status === 'active' && can(d, 'customers:update') ? (
            <Button variant="secondary" onClick={() => setMode('edit')}>
              {t('common.edit')}
            </Button>
          ) : null}
          {c.status === 'active' && can(d, 'customers:rotate_credentials') ? (
            <Button variant="secondary" onClick={() => setMode('rotate')}>
              {t('customers.rotate.title')}
            </Button>
          ) : null}
          {can(d, 'customers:deactivate') ? (
            <Button variant="secondary" onClick={() => setMode(c.status === 'active' ? 'deactivate' : 'reactivate')}>
              {c.status === 'active' ? t('customers.deactivate') : t('customers.reactivate')}
            </Button>
          ) : null}
          {can(d, 'customers:anonymize') ? (
            <Button variant="danger" onClick={() => setMode('anonymize')}>
              {t('customers.anonymize.title')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {sheet ? <VisitSheet customerId={c.id} source="manual_search" onClose={() => setSheet(false)} /> : null}
      {adjusting ? <AdjustDialog customerId={c.id} onClose={() => setAdjusting(false)} /> : null}
      {mode === 'rotate' ? <RotateDialog customer={c} onClose={() => setMode('view')} /> : null}
      {mode === 'anonymize' ? <AnonymizeDialog customer={c} onClose={() => setMode('view')} /> : null}
      {mode === 'deactivate' || mode === 'reactivate' ? (
        <ReasonDialog
          title={mode === 'deactivate' ? t('customers.deactivate') : t('customers.reactivate')}
          body={mode === 'deactivate' ? t('customers.deactivateBody') : t('customers.reactivateBody')}
          required={mode === 'deactivate'}
          pending={status.isPending}
          error={status.error}
          onClose={() => {
            status.reset();
            setMode('view');
          }}
          onSubmit={(reason) => status.mutate({ action: mode, reason })}
        />
      ) : null}

      {!anonymized ? (
        <Card className="flex flex-col gap-1 text-sm">
          <h2 className="mb-1 font-semibold">{t('customers.credentials.title')}</h2>
          <p>
            {t('customers.credentials.qr')}:{' '}
            {creds.qr ? t('customers.credentials.active', { since: formatDate(creds.qr.activeSince, i18n.language), used: formatDateTime(creds.qr.lastUsedAt, i18n.language) }) : t('customers.credentials.none')}
          </p>
          <p>
            {t('customers.credentials.cardLink')}:{' '}
            {creds.cardLink
              ? t('customers.credentials.active', { since: formatDate(creds.cardLink.activeSince, i18n.language), used: formatDateTime(creds.cardLink.lastUsedAt, i18n.language) })
              : t('customers.credentials.none')}
          </p>
        </Card>
      ) : null}

      {anonymized ? null : (
        <LoyaltyTabs
          customerId={c.id}
          customerName={fullName(c)}
          wallet={<CustomerWallet customerId={c.id} active={c.status === 'active'} />}
          consent={
        <section className="flex flex-col gap-2">
        {consent.data?.items.length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {consent.data.items.map((e, i) => (
              <li key={i}>
                {formatDateTime(e.at, i18n.language)} · {e.granted ? t('customers.consent.given') : t('customers.consent.withdrawn')}
                {e.channels.length ? ` (${e.channels.map((ch) => t(`customers.consent.${ch}`)).join(', ')})` : ''} · {t(`customers.consent.source.${e.source}`)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">—</p>
        )}
      </section>
          }
        />
      )}
    </div>
  );
}
