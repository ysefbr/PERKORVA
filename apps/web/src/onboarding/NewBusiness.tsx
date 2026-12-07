import { zodResolver } from '@hookform/resolvers/zod';
import { SLUG } from '@lp/contracts';
import { Alert, Button, CategoryIcon, Field, Input, LanguageSwitcher, Select, Spinner, ThemeToggle } from '@lp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { SignOutButton } from '../app/guards.js';
import { api, isApiError } from '../lib/api.js';
import { applyServerErrors, errorMessage, slugify } from '../lib/forms.js';
import { keys, useCategories } from '../lib/queries.js';
import type { Tenant } from '../lib/types.js';
import { Stepper } from './Stepper.js';
import { clearSignupHint, signupHint } from '../lib/signup-hints.js';

function Frame({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/" className="text-sm underline">
          {t('common.home')}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <LanguageSwitcher />
          <ThemeToggle />
          <SignOutButton />
        </div>
      </div>
      {children}
    </main>
  );
}

/** B-02 step 1: category grid (data from GET /categories; no category logic in the UI). */
export function CategoryStep() {
  const { t } = useTranslation();
  const categories = useCategories();
  const [query, setQuery] = useState('');
  const items = (categories.data?.items ?? []).filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()));
  // P15.3: a category chosen on the website is preselected when it is active (unknown ones are ignored).
  // The hint is cleared by the business step (on "Change", Back or creation), never during render:
  // React may render twice, and clearing here made the second render forget it.
  const hinted = signupHint('category');
  const hintValid = !!hinted && !!categories.data?.items.some((c) => c.code === hinted);
  useEffect(() => {
    if (hinted && categories.data && !hintValid) clearSignupHint('category');
  }, [hinted, hintValid, categories.data]);
  if (hintValid) return <Navigate to={`/onboarding/business?category=${encodeURIComponent(hinted)}`} replace />;
  return (
    <Frame>
      <Stepper current="category" />
      <h1 className="text-2xl font-semibold">{t('onboarding.category.title')}</h1>
      {(categories.data?.items.length ?? 0) > 12 ? (
        <Input aria-label={t('common.search')} placeholder={t('common.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
      ) : null}
      {categories.isPending ? <Spinner label={t('common.loading')} /> : null}
      {categories.isError ? <Alert tone="danger">{errorMessage(t, categories.error)}</Alert> : null}
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((c) => (
          <li key={c.code}>
            <Link
              to={`/onboarding/business?category=${encodeURIComponent(c.code)}`}
              className="flex h-full min-h-24 flex-col gap-2 rounded-xl border border-neutral-200 p-4 hover:border-brand-500 focus-visible:outline-2 focus-visible:outline-brand-500 dark:border-neutral-700"
            >
              <CategoryIcon iconKey={c.iconKey} className="size-8 text-brand-600" />
              <span className="font-semibold">{c.name}</span>
              {c.description ? <span className="text-sm text-neutral-500">{c.description}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

const Schema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().toLowerCase().regex(SLUG),
  phone: z.string().trim().min(4).max(32),
  city: z.string().trim().min(1).max(80),
  locale: z.enum(['fr', 'ar', 'en']),
});
type Values = z.infer<typeof Schema>;

/** B-02 step 2: business basics → POST /onboarding/tenants. */
export function BusinessStep() {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const categoryCode = params.get('category');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const categories = useCategories();
  const category = categories.data?.items.find((c) => c.code === categoryCode);
  const form = useForm<Values>({
    resolver: zodResolver(Schema),
    defaultValues: { name: '', slug: '', phone: '', city: '', locale: (i18n.language as Values['locale']) ?? 'fr' },
  });
  const [slugEdited, setSlugEdited] = useState(false);
  const [pendingLimit, setPendingLimit] = useState<number | null>(null);
  const slug = form.watch('slug');
  const availability = useQuery({
    queryKey: ['slug-availability', slug],
    queryFn: () => api<{ available: boolean }>(`/onboarding/slug-availability?slug=${encodeURIComponent(slug)}`),
    enabled: SLUG.test(slug),
    staleTime: 10_000,
  });

  const create = useMutation({
    mutationFn: (v: Values) => api<{ tenant: Tenant }>('/onboarding/tenants', { method: 'POST', body: { ...v, categoryCode } }),
    onSuccess: async ({ tenant }) => {
      clearSignupHint('category');
      await qc.invalidateQueries({ queryKey: keys.me });
      void navigate(`/t/${tenant.slug}/onboarding/details`, { replace: true });
    },
    onError: (e) => {
      setPendingLimit(null);
      if (isApiError(e, 'SLUG_TAKEN')) form.setError('slug', { type: 'server', message: t('errors.SLUG_TAKEN') });
      else if (isApiError(e, 'FORBIDDEN') && e.body.reason === 'pending_tenant_limit') setPendingLimit(Number(e.body.limit) || 3);
      else applyServerErrors(e, form.setError, t);
    },
  });

  if (!categoryCode) return <Navigate to="/onboarding" replace />;
  const { errors } = form.formState;
  const nameField = form.register('name');
  const slugField = form.register('slug');
  return (
    <Frame>
      <Stepper current="business" onBack={() => clearSignupHint('category')} />
      <h1 className="text-2xl font-semibold">{t('onboarding.business.title')}</h1>
      <Alert tone="info">{t('onboarding.business.scope')}</Alert>
      {category ? (
        <p className="flex items-center gap-2 text-neutral-600">
          <CategoryIcon iconKey={category.iconKey} className="size-5" /> {category.name} ·{' '}
          <Link to="/onboarding" className="underline" onClick={() => clearSignupHint('category')}>
            {t('common.change')}
          </Link>
        </p>
      ) : null}
      <form className="flex flex-col gap-4" noValidate onSubmit={form.handleSubmit((v) => create.mutate(v))}>
        {pendingLimit !== null ? (
          <Alert tone="warning">
            {t('onboarding.business.pendingLimit', { limit: pendingLimit })}{' '}
            <Link to="/businesses" className="underline">
              {t('onboarding.business.seeBusinesses')}
            </Link>
          </Alert>
        ) : create.isError && !Object.keys(errors).length ? (
          <Alert tone="danger">{errorMessage(t, create.error)}</Alert>
        ) : null}
        <Field id="name" label={t('fields.businessName')} error={errors.name && t('validation.required')}>
          <Input
            id="name"
            invalid={!!errors.name}
            {...nameField}
            onChange={(e) => {
              void nameField.onChange(e);
              if (!slugEdited) form.setValue('slug', slugify(e.target.value));
            }}
          />
        </Field>
        <Field
          id="slug"
          label={t('fields.slug')}
          hint={
            SLUG.test(slug) && availability.data
              ? availability.data.available
                ? t('onboarding.business.slugFree')
                : t('errors.SLUG_TAKEN')
              : t('onboarding.business.slugHint')
          }
          error={errors.slug && (errors.slug.message || t('onboarding.business.slugHint'))}
        >
          <Input
            id="slug"
            dir="ltr"
            invalid={!!errors.slug}
            {...slugField}
            onChange={(e) => {
              setSlugEdited(true);
              void slugField.onChange(e);
            }}
          />
        </Field>
        <Field id="phone" label={t('fields.phone')} hint={t('onboarding.business.phoneHint')} error={errors.phone && (errors.phone.message || t('validation.phone'))}>
          <Input id="phone" type="tel" dir="ltr" autoComplete="tel" invalid={!!errors.phone} {...form.register('phone')} />
        </Field>
        <Field id="city" label={t('fields.city')} error={errors.city && t('validation.required')}>
          <Input id="city" autoComplete="address-level2" invalid={!!errors.city} {...form.register('city')} />
        </Field>
        <Field id="locale" label={t('fields.businessLanguage')}>
          <Select id="locale" {...form.register('locale')}>
            <option value="fr">Français</option>
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </Select>
        </Field>
        <Button type="submit" disabled={create.isPending}>
          {t('onboarding.business.submit')}
        </Button>
      </form>
    </Frame>
  );
}
