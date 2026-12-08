import { zodResolver } from '@hookform/resolvers/zod';
import { formatMillimes, type Money } from '@lp/contracts/money';
import { Alert, Button, Card, Field, Input, Spinner } from '@lp/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { api, isApiError } from '../lib/api.js';
import { applyServerErrors, errorMessage } from '../lib/forms.js';
import { useTenantDetails } from '../lib/outlet.js';
import { useInvalidateTenant, useOnboarding, usePlans, useProgram } from '../lib/queries.js';
import { describeRules } from '../features/loyalty/LoyaltySettings.js';
import { Stepper } from './Stepper.js';
import { AbandonBusiness } from './AbandonBusiness.js';
import { nextStep } from './flow.js';
import { signupHint } from '../lib/signup-hints.js';

/** `/t/:slug/onboarding`: resume at the first unfinished step (B-02 "resume at onboarding_step"). */
export function OnboardingResume() {
  const { slug = '' } = useParams();
  const { t } = useTranslation();
  const status = useOnboarding(slug);
  if (status.isPending) return <Spinner label={t('common.loading')} />;
  if (status.isError) return <Alert tone="danger">{errorMessage(t, status.error)}</Alert>;
  return <Navigate to={`/t/${slug}/onboarding/${nextStep(status.data)}`} replace />;
}

const DetailsSchema = z.object({
  line1: z.string().trim().min(1).max(120),
  city: z.string().trim().min(1).max(80),
  postalCode: z.string().trim().max(12).optional(),
  contactEmail: z.union([z.literal(''), z.email()]),
  websiteUrl: z.union([z.literal(''), z.url({ protocol: /^https$/ })]),
});
type DetailsValues = z.infer<typeof DetailsSchema>;

/** B-02 step 3: details → PATCH /t/{slug}. Colours stay locked until a plan with custom branding. */
export function DetailsStep() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const navigate = useNavigate();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const form = useForm<DetailsValues>({
    resolver: zodResolver(DetailsSchema),
    defaultValues: {
      line1: d.tenant.address?.line1 ?? '',
      city: d.tenant.address?.city ?? '',
      postalCode: d.tenant.address?.postalCode ?? '',
      contactEmail: d.tenant.contactEmail ?? '',
      websiteUrl: d.tenant.websiteUrl ?? '',
    },
  });
  const save = useMutation({
    mutationFn: (v: DetailsValues) =>
      api(`/t/${d.tenant.slug}`, {
        method: 'PATCH',
        body: {
          address: { line1: v.line1, city: v.city, ...(v.postalCode ? { postalCode: v.postalCode } : {}) },
          contactEmail: v.contactEmail || null,
          websiteUrl: v.websiteUrl || null,
        },
      }),
    onSuccess: async () => {
      await invalidate();
      void navigate(`/t/${d.tenant.slug}/onboarding/services`);
    },
    onError: (e) => applyServerErrors(e, form.setError, t),
  });
  const { errors } = form.formState;
  return (
    <>
      <Stepper current="details" slug={d.tenant.slug} status={d.tenant.status} />
      <h1 className="mb-4 text-2xl font-semibold">{t('onboarding.details.title')}</h1>
      <form className="flex flex-col gap-4" noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))}>
        {save.isError && !Object.keys(errors).length ? <Alert tone="danger">{errorMessage(t, save.error)}</Alert> : null}
        <Field id="line1" label={t('fields.addressLine1')} error={errors.line1 && t('validation.required')}>
          <Input id="line1" autoComplete="street-address" invalid={!!errors.line1} {...form.register('line1')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="city" label={t('fields.city')} error={errors.city && t('validation.required')}>
            <Input id="city" invalid={!!errors.city} {...form.register('city')} />
          </Field>
          <Field id="postalCode" label={t('fields.postalCode')}>
            <Input id="postalCode" dir="ltr" {...form.register('postalCode')} />
          </Field>
        </div>
        <Field id="contactEmail" label={t('fields.contactEmail')} error={errors.contactEmail && t('validation.email')}>
          <Input id="contactEmail" type="email" dir="ltr" invalid={!!errors.contactEmail} {...form.register('contactEmail')} />
        </Field>
        <Field id="websiteUrl" label={t('fields.website')} hint="https://…" error={errors.websiteUrl && t('validation.httpsUrl')}>
          <Input id="websiteUrl" type="url" dir="ltr" invalid={!!errors.websiteUrl} {...form.register('websiteUrl')} />
        </Field>
        <Alert tone="info">{t('onboarding.details.brandingLater')}</Alert>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={save.isPending}>
            {t('common.continue')}
          </Button>
          <Link to={`/t/${d.tenant.slug}/onboarding/services`} className="inline-flex min-h-12 items-center px-4 underline">
            {t('common.skip')}
          </Link>
        </div>
      </form>
      {d.tenant.status === 'pending' ? <AbandonBusiness slug={d.tenant.slug} name={d.tenant.name} /> : null}
    </>
  );
}

function Price({ money, per }: { money: Money | null; per: string }) {
  const { i18n } = useTranslation();
  if (!money) return null;
  return (
    <p className="text-2xl font-semibold" dir="ltr">
      {formatMillimes(money.amountMinor, i18n.language, money.currency)} <span className="text-sm font-normal text-neutral-500">/ {per}</span>
    </p>
  );
}

const FEATURE_KEYS = ['custom_branding', 'apple_wallet', 'google_wallet', 'analytics_advanced', 'notifications', 'export'] as const;
const LIMIT_KEYS = ['customers_limit', 'seats_limit', 'branches_limit'] as const;

/**
 * Plan page, no longer a setup step (ADR 0023): saving the services starts the Trial plan. It opens when
 * no trial is left (plan cards → subscribe from Billing) or when starting the trial failed (retry).
 */
export function PlanStep() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const navigate = useNavigate();
  const plans = usePlans();
  const status = useOnboarding(d.tenant.slug);
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const [interval, setInterval] = useState<'month' | 'year'>('month');
  // P15.3: the plan chosen on the website is highlighted when it exists (a hint, never a choice made for the owner).
  const hintedPlan = signupHint('plan');
  const start = useMutation({
    mutationFn: () => api(`/t/${d.tenant.slug}/onboarding/start-trial`, { method: 'POST', body: {} }),
    onSuccess: async () => {
      await invalidate();
      void navigate(`/t/${d.tenant.slug}/onboarding/loyalty`, { replace: true });
    },
    // Another business used the trial meanwhile: refresh so the cards switch to "Subscribe".
    onError: (e) => {
      if (isApiError(e, 'TRIAL_ALREADY_USED')) void status.refetch();
    },
  });
  if (d.tenant.status !== 'pending') return <Navigate to={`/t/${d.tenant.slug}/onboarding/loyalty`} replace />;
  if (status.isPending) return <Spinner label={t('common.loading')} />;
  const trialAvailable = status.data?.trialAvailable !== false;
  const billing = `/t/${d.tenant.slug}/billing`;
  // First purchase without a trial: the Billing page takes the payment (gateway or bank transfer).
  const subscribe = (planCode: string) => void navigate(`${billing}?plan=${encodeURIComponent(planCode)}&interval=${interval}`);
  if (trialAvailable) {
    return (
      <>
        <Stepper current="plan" slug={d.tenant.slug} status={d.tenant.status} />
        <h1 className="mb-2 text-2xl font-semibold">{t('onboarding.plan.trialTitle')}</h1>
        <p className="mb-4 text-neutral-600 dark:text-neutral-400">{t('onboarding.plan.trialText')}</p>
        {start.isError ? <Alert tone="danger">{errorMessage(t, start.error)}</Alert> : null}
        <Button className="w-fit" disabled={start.isPending} onClick={() => start.mutate()}>
          {t('onboarding.plan.trialStart')}
        </Button>
      </>
    );
  }
  if (status.data?.paymentPending) {
    return (
      <>
        <Stepper current="plan" slug={d.tenant.slug} status={d.tenant.status} />
        <h1 className="mb-4 text-2xl font-semibold">{t('onboarding.plan.title')}</h1>
        <Alert tone="info">
          {t('onboarding.plan.paymentPending')}{' '}
          <Link className="underline" to={billing}>
            {t('onboarding.plan.seePayment')}
          </Link>
        </Alert>
      </>
    );
  }
  return (
    <>
      <Stepper current="plan" slug={d.tenant.slug} status={d.tenant.status} />
      <h1 className="mb-2 text-2xl font-semibold">{t('onboarding.plan.title')}</h1>
      <div className="mb-4">
        <Alert tone="info">{t('onboarding.plan.trialUsed')}</Alert>
      </div>
      <div role="radiogroup" aria-label={t('onboarding.plan.interval')} className="mb-4 inline-flex rounded-lg border border-neutral-300 p-1">
        {(['month', 'year'] as const).map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={interval === i}
            onClick={() => setInterval(i)}
            className={`min-h-10 rounded-md px-4 ${interval === i ? 'bg-brand-600 text-white' : ''}`}
          >
            {t(`onboarding.plan.${i}`)}
          </button>
        ))}
      </div>
      {start.isError ? <Alert tone="danger">{errorMessage(t, start.error)}</Alert> : null}
      {plans.isPending ? <Spinner label={t('common.loading')} /> : null}
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {plans.data?.items.map((p) => (
          <div key={p.code} data-plan={p.code} aria-current={p.code === hintedPlan ? 'true' : undefined} className={p.code === hintedPlan ? 'rounded-xl ring-2 ring-brand-600' : ''}>
          <Card className="flex h-full flex-col gap-3">
            {p.code === hintedPlan ? <span className="w-fit rounded bg-brand-600 px-2 py-0.5 text-xs font-medium text-white">{t('onboarding.plan.chosen')}</span> : null}
            <h2 className="text-lg font-semibold">{p.name}</h2>
            <Price money={interval === 'month' ? p.prices.month : p.prices.year} per={t(`onboarding.plan.per_${interval}`)} />
            <ul className="flex flex-col gap-1 text-sm">
              {LIMIT_KEYS.map((k) => (
                <li key={k}>{t(`entitlements.${k}`, { count: (p.entitlements[k] as number | null) ?? -1, value: p.entitlements[k] ?? '∞' })}</li>
              ))}
              <li>{t('entitlements.earning_models', { models: ((p.entitlements.earning_models as string[] | undefined) ?? []).map((m) => t(`earningModels.${m}`)).join(', ') })}</li>
              {FEATURE_KEYS.filter((k) => p.entitlements[k] === true).map((k) => (
                <li key={k}>✓ {t(`entitlements.${k}`)}</li>
              ))}
            </ul>
            <Button className="mt-auto" onClick={() => subscribe(p.code)}>
              {t('onboarding.plan.subscribe')}
            </Button>
          </Card>
          </div>
        ))}
      </div>
      <AbandonBusiness slug={d.tenant.slug} name={d.tenant.name} />
    </>
  );
}

/** B-02 step 8 "Activate" (§14.1 step 9): summary, then the program goes live and onboarding ends. */
export function FinishStep() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const program = useProgram(d.tenant.slug);
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const activate = useMutation({
    mutationFn: () => api(`/t/${d.tenant.slug}/onboarding/activate-program`, { method: 'POST' }),
    onSuccess: () => invalidate(),
  });
  if (program.isPending) return <Spinner label={t('common.loading')} />;
  const v = program.data?.version ?? null;
  const live = program.data?.status === 'active' && d.tenant.onboardingStep === 'done';
  return (
    <>
      <Stepper current="finish" slug={d.tenant.slug} status={d.tenant.status} />
      <h1 className="mb-4 text-2xl font-semibold">{live ? t('onboarding.finish.title') : t('onboarding.finish.activateTitle')}</h1>
      <Card className="flex flex-col gap-2">
        <p>
          <strong>{d.tenant.name}</strong> · {d.category.name}
        </p>
        {d.entitlements.planCode ? <p>{t('onboarding.finish.plan', { plan: d.entitlements.planCode })}</p> : null}
        {d.tenant.trialEndsAt ? <p>{t('banner.trial', { date: new Date(d.tenant.trialEndsAt).toLocaleDateString(i18n.language) })}</p> : null}
        {v ? <p>{describeRules(t, i18n.language, d.tenant.currency, v)}</p> : null}
      </Card>
      {activate.isError ? (
        <div className="mt-4">
          <Alert tone="danger">{errorMessage(t, activate.error)}</Alert>
        </div>
      ) : null}
      {!v ? (
        <div className="mt-4 flex flex-col items-start gap-3">
          <Alert tone="warning">{t('onboarding.finish.noProgram')}</Alert>
          <Link to={`/t/${d.tenant.slug}/onboarding/loyalty`} className="underline">
            {t('onboarding.steps.loyalty')}
          </Link>
        </div>
      ) : live ? (
        <>
          <p className="my-4">{t('onboarding.finish.next')}</p>
          <div className="flex flex-wrap gap-3">
            <Link to={`/t/${d.tenant.slug}/customers/new`} className="inline-flex min-h-12 items-center rounded-lg bg-brand-600 px-4 font-medium text-white">
              {t('home.nextCustomer')}
            </Link>
            <Link to={`/t/${d.tenant.slug}/scan`} className="inline-flex min-h-12 items-center rounded-lg px-4 font-medium ring-1 ring-current/20">
              {t('nav.scan')}
            </Link>
          </div>
        </>
      ) : (
        <div className="mt-4">
          <Button disabled={activate.isPending} onClick={() => activate.mutate()}>
            {t('onboarding.finish.activate')}
          </Button>
        </div>
      )}
    </>
  );
}
