import { zodResolver } from '@hookform/resolvers/zod';
import { WEEKDAYS } from '@lp/contracts';
import { Alert, Button, Card, Checkbox, Field, Input, Spinner } from '@lp/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { api, isApiError } from '../../lib/api.js';
import { applyServerErrors, errorMessage } from '../../lib/forms.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can, useBranches, useInvalidateTenant } from '../../lib/queries.js';
import type { Branch } from '../../lib/types.js';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const Day = z.object({ open: z.boolean(), from: z.string(), to: z.string() });
const Schema = z
  .object({
    name: z.string().trim().min(1).max(80),
    phone: z.string().trim().max(32),
    line1: z.string().trim().max(120),
    city: z.string().trim().max(80),
    latitude: z.string().trim(),
    longitude: z.string().trim(),
    hours: z.record(z.enum(WEEKDAYS), Day),
  })
  .refine((v) => (v.latitude === '') === (v.longitude === ''), { path: ['longitude'], message: 'pair' })
  .refine((v) => Object.values(v.hours).every((d) => !d.open || (HHMM.test(d.from) && HHMM.test(d.to) && d.from < d.to)), {
    path: ['hours'],
    message: 'hours',
  });
type Values = z.infer<typeof Schema>;

const emptyHours = () => Object.fromEntries(WEEKDAYS.map((d) => [d, { open: false, from: '09:00', to: '18:00' }])) as Values['hours'];

function toValues(b?: Branch): Values {
  const hours = emptyHours();
  for (const d of WEEKDAYS) {
    const first = b?.openingHours?.[d]?.[0];
    if (first) hours[d] = { open: true, from: first.open, to: first.close };
  }
  return {
    name: b?.name ?? '',
    phone: b?.phone ?? '',
    line1: b?.address?.line1 ?? '',
    city: b?.address?.city ?? '',
    latitude: b?.latitude?.toString() ?? '',
    longitude: b?.longitude?.toString() ?? '',
    hours,
  };
}

function toBody(v: Values) {
  const openingHours = Object.fromEntries(WEEKDAYS.filter((d) => v.hours[d].open).map((d) => [d, [{ open: v.hours[d].from, close: v.hours[d].to }]]));
  return {
    name: v.name,
    phone: v.phone || null,
    address: v.city ? { city: v.city, ...(v.line1 ? { line1: v.line1 } : {}) } : null,
    latitude: v.latitude ? Number(v.latitude) : null,
    longitude: v.longitude ? Number(v.longitude) : null,
    openingHours: Object.keys(openingHours).length ? openingHours : null,
  };
}

function BranchForm({ branch, onDone }: { branch?: Branch; onDone: () => void }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const form = useForm<Values>({ resolver: zodResolver(Schema), defaultValues: toValues(branch) });
  const save = useMutation({
    mutationFn: (v: Values) =>
      branch
        ? api(`/t/${d.tenant.slug}/branches/${branch.id}`, { method: 'PATCH', body: toBody(v) })
        : api(`/t/${d.tenant.slug}/branches`, { method: 'POST', body: toBody(v) }),
    onSuccess: async () => {
      await invalidate();
      onDone();
    },
    onError: (e) => {
      if (isApiError(e, 'NAME_TAKEN')) form.setError('name', { type: 'server', message: t('errors.NAME_TAKEN') });
      else applyServerErrors(e, form.setError, t);
    },
  });
  const { errors } = form.formState;
  const hours = form.watch('hours');
  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))}>
      {save.isError && !Object.keys(errors).length ? <Alert tone="danger">{errorMessage(t, save.error)}</Alert> : null}
      <Field id="b-name" label={t('fields.locationName')} error={errors.name?.message && (errors.name.type === 'server' ? errors.name.message : t('validation.required'))}>
        <Input id="b-name" invalid={!!errors.name} {...form.register('name')} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="b-line1" label={t('fields.addressLine1')}>
          <Input id="b-line1" {...form.register('line1')} />
        </Field>
        <Field id="b-city" label={t('fields.city')}>
          <Input id="b-city" {...form.register('city')} />
        </Field>
        <Field id="b-phone" label={t('fields.phone')} error={errors.phone && (errors.phone.message || t('validation.phone'))}>
          <Input id="b-phone" type="tel" dir="ltr" invalid={!!errors.phone} {...form.register('phone')} />
        </Field>
      </div>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">{t('locations.pin')}</legend>
        <Field id="b-lat" label={t('fields.latitude')}>
          <Input id="b-lat" inputMode="decimal" dir="ltr" {...form.register('latitude')} />
        </Field>
        <Field id="b-lng" label={t('fields.longitude')} error={errors.longitude && t('locations.pinPair')}>
          <Input id="b-lng" inputMode="decimal" dir="ltr" invalid={!!errors.longitude} {...form.register('longitude')} />
        </Field>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('locations.hours')}</legend>
        <p className="text-sm text-neutral-500">{t('locations.hoursHint')}</p>
        {WEEKDAYS.map((day) => (
          <div key={day} className="flex flex-wrap items-center gap-3">
            <div className="w-36">
              <Checkbox label={t(`weekdays.${day}`)} {...form.register(`hours.${day}.open`)} />
            </div>
            {hours[day].open ? (
              <>
                <Input aria-label={t('locations.opens')} type="time" dir="ltr" className="w-32" {...form.register(`hours.${day}.from`)} />
                <Input aria-label={t('locations.closes')} type="time" dir="ltr" className="w-32" {...form.register(`hours.${day}.to`)} />
              </>
            ) : null}
          </div>
        ))}
        {errors.hours ? <p className="text-sm text-danger-600">{t('locations.hoursInvalid')}</p> : null}
      </fieldset>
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

/** B-13 Locations (`/t/:slug/settings/locations`, branches:manage). */
export function Locations() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const branches = useBranches(d.tenant.slug);
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const toggle = useMutation({
    mutationFn: (b: Branch) => api(`/t/${d.tenant.slug}/branches/${b.id}`, { method: 'PATCH', body: { status: b.status === 'active' ? 'closed' : 'active' } }),
    onSuccess: () => invalidate(),
  });
  const manage = can(d, 'branches:manage');
  const limit = d.entitlements.values.branches_limit;
  const atLimit = typeof limit === 'number' && d.usage.branches >= limit;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t('locations.title')}</h1>
        {manage && editing === null ? (
          <Button disabled={atLimit} onClick={() => setEditing('new')}>
            {t('locations.add')}
          </Button>
        ) : null}
      </div>
      {atLimit ? <Alert tone="info">{t('errors.PLAN_LIMIT_REACHED', { key: 'branches_limit', limit, current: d.usage.branches })}</Alert> : null}
      {toggle.isError ? (
        <Alert tone="danger">
          {isApiError(toggle.error, 'INVALID_TRANSITION') ? t('locations.lastActive') : errorMessage(t, toggle.error)}
        </Alert>
      ) : null}
      {editing === 'new' ? (
        <Card>
          <BranchForm onDone={() => setEditing(null)} />
        </Card>
      ) : null}
      {branches.isPending ? <Spinner label={t('common.loading')} /> : null}
      <ul className="flex flex-col gap-3">
        {branches.data?.items.map((b) => (
          <li key={b.id}>
            <Card>
              {editing === b.id ? (
                <BranchForm branch={b} onDone={() => setEditing(null)} />
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {b.name} {b.status === 'closed' ? <span className="text-sm text-neutral-500">· {t('locations.closed')}</span> : null}
                    </p>
                    <p className="text-sm text-neutral-500">{[b.address?.line1, b.address?.city, b.phone].filter(Boolean).join(' · ')}</p>
                  </div>
                  {manage ? (
                    <div className="flex gap-2">
                      <Button variant="secondary" onClick={() => setEditing(b.id)}>
                        {t('common.edit')}
                      </Button>
                      <Button variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(b)}>
                        {b.status === 'active' ? t('locations.close') : t('locations.reopen')}
                      </Button>
                    </div>
                  ) : null}
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
