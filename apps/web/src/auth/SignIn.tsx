import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Field, Input } from '@lp/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { api, isApiError, setCsrfToken } from '../lib/api.js';
import { errorMessage } from '../lib/forms.js';
import { keys } from '../lib/queries.js';
import type { Me } from '../lib/types.js';
import { AuthLayout } from './AuthLayout.js';

const Schema = z.object({ email: z.email(), password: z.string().min(1), totp: z.string().trim().optional() });
type Values = z.infer<typeof Schema>;

export function SignIn() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [needsTotp, setNeedsTotp] = useState(false);
  const form = useForm<Values>({ resolver: zodResolver(Schema) });

  const login = useMutation({
    mutationFn: (v: Values) => api<Me>('/auth/login', { method: 'POST', body: { email: v.email, password: v.password, ...(v.totp ? { totp: v.totp } : {}) } }),
    onSuccess: (me) => {
      setCsrfToken(me.csrfToken);
      qc.setQueryData(keys.me, me);
      // Back to a pending invitation after the sign-in detour (B-01 "Accept invitation").
      void navigate(sessionStorage.getItem('lp.invitation') ? '/accept-invitation' : '/', { replace: true });
    },
    onError: (e) => {
      if (isApiError(e, 'MFA_REQUIRED')) setNeedsTotp(true);
    },
  });
  const resend = useMutation({ mutationFn: (email: string) => api('/auth/verify-email/resend', { method: 'POST', body: { email } }) });

  const err = login.error;
  const { errors } = form.formState;
  return (
    <AuthLayout title={t('auth.signIn.title')}>
      <form className="flex flex-col gap-4" noValidate onSubmit={form.handleSubmit((v) => login.mutate(v))}>
        {err && !isApiError(err, 'MFA_REQUIRED') ? (
          <Alert tone="danger">
            {isApiError(err, 'ACCOUNT_LOCKED') && typeof err.body.retryAfterSeconds === 'number'
              ? t('errors.ACCOUNT_LOCKED_FOR', { minutes: Math.ceil(err.body.retryAfterSeconds / 60) })
              : errorMessage(t, err)}
            {isApiError(err, 'EMAIL_NOT_VERIFIED') ? (
              <div className="mt-2">
                <Button variant="secondary" disabled={resend.isPending || resend.isSuccess} onClick={() => resend.mutate(form.getValues('email'))}>
                  {resend.isSuccess ? t('auth.verify.resent') : t('auth.verify.resend')}
                </Button>
              </div>
            ) : null}
          </Alert>
        ) : null}
        <Field id="email" label={t('fields.email')} error={errors.email && t('validation.email')}>
          <Input id="email" type="email" autoComplete="username" invalid={!!errors.email} {...form.register('email')} />
        </Field>
        <Field id="password" label={t('fields.password')} error={errors.password && t('validation.required')}>
          <Input id="password" type="password" autoComplete="current-password" invalid={!!errors.password} {...form.register('password')} />
        </Field>
        {needsTotp ? (
          <Field id="totp" label={t('auth.signIn.totp')} hint={t('auth.signIn.totpHint')}>
            <Input id="totp" inputMode="numeric" autoComplete="one-time-code" autoFocus {...form.register('totp')} />
          </Field>
        ) : null}
        <Button type="submit" disabled={login.isPending}>
          {t('auth.signIn.submit')}
        </Button>
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <Link className="text-brand-600 underline" to="/forgot-password">
            {t('auth.signIn.forgot')}
          </Link>
          <Link className="text-brand-600 underline" to="/register">
            {t('auth.signIn.register')}
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
