import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Field, Input } from '@lp/ui';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import { captureSignupHints } from '../lib/signup-hints.js';
import { z } from 'zod';
import { api } from '../lib/api.js';
import { applyServerErrors, errorMessage } from '../lib/forms.js';
import { AuthLayout } from './AuthLayout.js';

const Schema = z.object({
  fullName: z.string().trim().min(1).max(120),
  email: z.email(),
  password: z.string().min(10).max(128),
});
type Values = z.infer<typeof Schema>;

export function Register() {
  const { t, i18n } = useTranslation();
  const form = useForm<Values>({ resolver: zodResolver(Schema) });
  // P15.3: plan, category and language chosen on the public website (hints only).
  const [params] = useSearchParams();
  useEffect(() => {
    const lang = captureSignupHints(params);
    if (lang && lang !== i18n.language) void i18n.changeLanguage(lang);
  }, [params, i18n]);
  const register = useMutation({
    mutationFn: (v: Values) => api('/auth/register', { method: 'POST', body: { ...v, locale: i18n.language } }),
    onError: (e) => applyServerErrors(e, form.setError, t),
  });
  const { errors } = form.formState;

  if (register.isSuccess) {
    return (
      <AuthLayout title={t('auth.register.checkEmailTitle')}>
        <p>{t('auth.register.checkEmail', { email: form.getValues('email') })}</p>
        <Link className="mt-6 inline-block text-brand-600 underline" to="/sign-in">
          {t('auth.backToSignIn')}
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t('auth.register.title')}>
      <form className="flex flex-col gap-4" noValidate onSubmit={form.handleSubmit((v) => register.mutate(v))}>
        {register.error && !errors.password ? <Alert tone="danger">{errorMessage(t, register.error)}</Alert> : null}
        <Field id="fullName" label={t('fields.fullName')} error={errors.fullName && t('validation.required')}>
          <Input id="fullName" autoComplete="name" invalid={!!errors.fullName} {...form.register('fullName')} />
        </Field>
        <Field id="email" label={t('fields.email')} error={errors.email && t('validation.email')}>
          <Input id="email" type="email" autoComplete="email" invalid={!!errors.email} {...form.register('email')} />
        </Field>
        <Field
          id="password"
          label={t('fields.password')}
          hint={t('auth.register.passwordHint')}
          error={errors.password && (errors.password.type === 'server' ? errors.password.message : t('auth.register.passwordHint'))}
        >
          <Input id="password" type="password" autoComplete="new-password" invalid={!!errors.password} {...form.register('password')} />
        </Field>
        <Button type="submit" disabled={register.isPending}>
          {t('auth.register.submit')}
        </Button>
        <Link className="text-sm text-brand-600 underline" to="/sign-in">
          {t('auth.register.haveAccount')}
        </Link>
      </form>
    </AuthLayout>
  );
}
