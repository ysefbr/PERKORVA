import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Field, Input } from '@lp/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { z } from 'zod';
import { api } from '../lib/api.js';
import { applyServerErrors, errorMessage } from '../lib/forms.js';
import { AuthLayout, takeFragmentToken } from './AuthLayout.js';

export function ForgotPassword() {
  const { t } = useTranslation();
  const form = useForm<{ email: string }>({ resolver: zodResolver(z.object({ email: z.email() })) });
  const forgot = useMutation({ mutationFn: (email: string) => api('/auth/password/forgot', { method: 'POST', body: { email } }) });
  return (
    <AuthLayout title={t('auth.forgot.title')}>
      {forgot.isSuccess ? (
        <Alert tone="success">{t('auth.forgot.sent')}</Alert>
      ) : (
        <form className="flex flex-col gap-4" noValidate onSubmit={form.handleSubmit((v) => forgot.mutate(v.email))}>
          {forgot.isError ? <Alert tone="danger">{errorMessage(t, forgot.error)}</Alert> : null}
          <Field id="email" label={t('fields.email')} error={form.formState.errors.email && t('validation.email')}>
            <Input id="email" type="email" autoComplete="email" invalid={!!form.formState.errors.email} {...form.register('email')} />
          </Field>
          <Button type="submit" disabled={forgot.isPending}>
            {t('auth.forgot.submit')}
          </Button>
        </form>
      )}
      <Link className="mt-6 inline-block text-sm text-brand-600 underline" to="/sign-in">
        {t('auth.backToSignIn')}
      </Link>
    </AuthLayout>
  );
}

export function ResetPassword() {
  const { t } = useTranslation();
  const [token] = useState(takeFragmentToken);
  const form = useForm<{ password: string }>({ resolver: zodResolver(z.object({ password: z.string().min(10).max(128) })) });
  const reset = useMutation({
    mutationFn: (password: string) => api('/auth/password/reset', { method: 'POST', body: { token, password } }),
    onError: (e) => applyServerErrors(e, form.setError, t),
  });
  const pwError = form.formState.errors.password;
  return (
    <AuthLayout title={t('auth.reset.title')}>
      {!token ? (
        <Alert tone="danger">{t('errors.TOKEN_INVALID_OR_EXPIRED')}</Alert>
      ) : reset.isSuccess ? (
        <Alert tone="success">{t('auth.reset.done')}</Alert>
      ) : (
        <form className="flex flex-col gap-4" noValidate onSubmit={form.handleSubmit((v) => reset.mutate(v.password))}>
          {reset.isError && !pwError ? <Alert tone="danger">{errorMessage(t, reset.error)}</Alert> : null}
          <Field id="password" label={t('auth.reset.newPassword')} hint={t('auth.register.passwordHint')} error={pwError && (pwError.message || t('auth.register.passwordHint'))}>
            <Input id="password" type="password" autoComplete="new-password" invalid={!!pwError} {...form.register('password')} />
          </Field>
          <Button type="submit" disabled={reset.isPending}>
            {t('auth.reset.submit')}
          </Button>
        </form>
      )}
      <Link className="mt-6 inline-block text-sm text-brand-600 underline" to="/sign-in">
        {t('auth.backToSignIn')}
      </Link>
    </AuthLayout>
  );
}
