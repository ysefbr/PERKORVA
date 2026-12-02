import { Alert, Spinner } from '@lp/ui';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api } from '../lib/api.js';
import { errorMessage } from '../lib/forms.js';
import { AuthLayout, takeFragmentToken } from './AuthLayout.js';

export function VerifyEmail() {
  const { t } = useTranslation();
  const [token] = useState(takeFragmentToken);
  const verify = useMutation({ mutationFn: (tk: string) => api('/auth/verify-email', { method: 'POST', body: { token: tk } }) });
  const { mutate } = verify;
  useEffect(() => {
    if (token) mutate(token);
  }, [token, mutate]);

  return (
    <AuthLayout title={t('auth.verify.title')}>
      {!token ? <Alert tone="danger">{t('errors.TOKEN_INVALID_OR_EXPIRED')}</Alert> : null}
      {verify.isPending ? <Spinner label={t('common.loading')} /> : null}
      {verify.isSuccess ? <Alert tone="success">{t('auth.verify.done')}</Alert> : null}
      {verify.isError ? <Alert tone="danger">{errorMessage(t, verify.error)}</Alert> : null}
      <Link className="mt-6 inline-block text-brand-600 underline" to="/sign-in">
        {t('auth.backToSignIn')}
      </Link>
    </AuthLayout>
  );
}
