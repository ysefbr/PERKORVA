import { LOCALES } from '@lp/contracts';
import { Alert, Button, Card, Checkbox, Field, Input, Select } from '@lp/ui';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { api, isApiError, newIdempotencyKey } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can, useBranches, useInvalidateTenant } from '../../lib/queries.js';
import { VisitSheet } from '../visits/VisitSheet.js';
import type { Customer, Handoff } from '../../lib/types.js';
import { HandoffPanel } from './Handoff.js';

const CHANNELS = ['sms', 'whatsapp', 'email'] as const;
const LOCALE_NAMES = { fr: 'Français', ar: 'العربية', en: 'English' } as const;

/** Consent ticks: unticked by default (B-06); channels only once consent is given. */
export function ConsentFields({ granted, channels, onChange }: { granted: boolean; channels: string[]; onChange: (granted: boolean, channels: string[]) => void }) {
  const { t } = useTranslation();
  return (
    <fieldset className="flex flex-col">
      <legend className="mb-1 text-sm font-medium">{t('customers.consent.title')}</legend>
      <Checkbox label={t('customers.consent.granted')} checked={granted} onChange={(e) => onChange(e.target.checked, e.target.checked ? channels : [])} />
      {granted ? (
        <div className="flex flex-wrap gap-x-4 ps-8">
          {CHANNELS.map((c) => (
            <Checkbox
              key={c}
              label={t(`customers.consent.${c}`)}
              checked={channels.includes(c)}
              onChange={(e) => onChange(true, e.target.checked ? [...channels, c] : channels.filter((x) => x !== c))}
            />
          ))}
        </div>
      ) : null}
    </fieldset>
  );
}

/** B-06 Customer registration (`/t/:slug/customers/new`, customers:create). `?phone=` pre-fills. */
export function RegisterCustomer() {
  const [round, setRound] = useState(0);
  return <RegisterForm key={round} onAnother={() => setRound((n) => n + 1)} />;
}

function RegisterForm({ onAnother }: { onAnother: () => void }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const [params] = useSearchParams();
  const branches = useBranches(slug);
  const invalidate = useInvalidateTenant(slug);
  const key = useRef(newIdempotencyKey());
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState(params.get('phone') ?? '');
  const [noPhone, setNoPhone] = useState(false);
  const [email, setEmail] = useState('');
  const [homeBranchId, setHomeBranchId] = useState('');
  const [locale, setLocale] = useState('');
  const [consent, setConsent] = useState<{ granted: boolean; channels: string[] }>({ granted: false, channels: [] });
  const [touched, setTouched] = useState(false);
  const [sheet, setSheet] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () =>
      api<{ customer: Customer } & Handoff>(`/t/${slug}/customers`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key.current },
        body: {
          firstName: firstName.trim(),
          ...(lastName.trim() ? { lastName: lastName.trim() } : {}),
          ...(noPhone ? { noPhone: true } : { phone: phone.trim() }),
          ...(email.trim() ? { email: email.trim() } : {}),
          ...(homeBranchId ? { homeBranchId } : {}),
          ...(locale ? { preferredLocale: locale } : {}),
          marketingConsent: consent,
        },
      }),
    onSuccess: async () => {
      key.current = newIdempotencyKey();
      await invalidate();
    },
  });

  if (create.isSuccess) {
    const c = create.data.customer;
    return (
      <Card>
        {sheet ? <VisitSheet customerId={sheet} source="manual_search" onClose={() => setSheet(null)} /> : null}
        <HandoffPanel
          handoff={create.data}
          name={c.firstName}
          after={
            <div className="flex flex-wrap gap-3">
              {can(d, 'visits:create') ? <Button onClick={() => setSheet(c.id)}>{t('visit.recordNow')}</Button> : null}
              <Link to={`/t/${slug}/customers/${c.id}`} className="inline-flex min-h-12 items-center rounded-lg px-4 font-medium ring-1 ring-current/20">
                {t('customers.openProfile')}
              </Link>
              <Button variant="secondary" onClick={onAnother}>
                {t('customers.registerAnother')}
              </Button>
            </div>
          }
        />
      </Card>
    );
  }

  const err = create.error;
  const missingName = touched && !firstName.trim();
  const missingPhone = touched && !noPhone && !phone.trim();
  const phoneInvalid = isApiError(err, 'VALIDATION_FAILED') && !!err.body.errors?.some((e) => e.path === 'phone');
  const emailInvalid = isApiError(err, 'VALIDATION_FAILED') && !!err.body.errors?.some((e) => e.path === 'email');
  const activeBranches = branches.data?.items.filter((b) => b.status === 'active') ?? [];

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('customers.register')}</h1>
      <Card>
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setTouched(true);
            if (firstName.trim() && (noPhone || phone.trim())) create.mutate();
          }}
        >
          {isApiError(err, 'PHONE_EXISTS') ? (
            <Alert tone="warning">
              {t('errors.PHONE_EXISTS')}{' '}
              {typeof err.body.customerId === 'string' ? (
                <Link className="underline" to={`/t/${slug}/customers/${err.body.customerId}`}>
                  {err.body.customerStatus === 'deactivated' ? t('customers.openToReactivate') : t('customers.openProfile')}
                </Link>
              ) : null}
            </Alert>
          ) : err && !phoneInvalid && !emailInvalid ? (
            <Alert tone="danger">{errorMessage(t, err)}</Alert>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="c-first" label={`${t('customers.firstName')} *`} error={missingName ? t('validation.required') : undefined}>
              <Input id="c-first" autoComplete="off" maxLength={60} invalid={missingName} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            </Field>
            <Field id="c-last" label={t('customers.lastName')}>
              <Input id="c-last" autoComplete="off" maxLength={60} value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </Field>
            {!noPhone ? (
              <Field
                id="c-phone"
                label={`${t('fields.phone')} *`}
                hint={t('onboarding.business.phoneHint')}
                error={missingPhone ? t('validation.required') : phoneInvalid ? t('validation.phone') : undefined}
              >
                <Input id="c-phone" type="tel" dir="ltr" autoComplete="off" invalid={missingPhone || phoneInvalid} value={phone} onChange={(e) => setPhone(e.target.value)} />
              </Field>
            ) : null}
            <Field id="c-email" label={t('fields.email')} error={emailInvalid ? t('validation.email') : undefined}>
              <Input id="c-email" type="email" dir="ltr" autoComplete="off" invalid={emailInvalid} value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
          </div>
          <Checkbox
            label={t('customers.noPhone')}
            checked={noPhone}
            onChange={(e) => {
              setNoPhone(e.target.checked);
              if (e.target.checked) setPhone('');
            }}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            {activeBranches.length > 1 ? (
              <Field id="c-branch" label={t('customers.homeLocation')}>
                <Select id="c-branch" value={homeBranchId} onChange={(e) => setHomeBranchId(e.target.value)}>
                  <option value="">—</option>
                  {activeBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Field id="c-locale" label={t('customers.language')}>
              <Select id="c-locale" value={locale} onChange={(e) => setLocale(e.target.value)}>
                <option value="">—</option>
                {LOCALES.map((l) => (
                  <option key={l} value={l}>
                    {LOCALE_NAMES[l]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <ConsentFields granted={consent.granted} channels={consent.channels} onChange={(granted, channels) => setConsent({ granted, channels })} />
          <div>
            <Button type="submit" disabled={create.isPending}>
              {t('customers.registerSubmit')}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
