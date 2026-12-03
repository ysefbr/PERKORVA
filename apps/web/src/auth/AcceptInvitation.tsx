import { Alert, Button, CategoryIcon, Field, Input, Spinner } from '@lp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { api, isApiError, setCsrfToken } from '../lib/api.js';
import { errorMessage } from '../lib/forms.js';
import { keys, useMe } from '../lib/queries.js';
import type { InvitationPreview } from '../lib/types.js';
import { AuthLayout, takeFragmentToken } from './AuthLayout.js';

/**
 * The token survives a sign-in detour in sessionStorage (this tab only) and is dropped once the
 * invitation is accepted. It never goes into a URL the server sees.
 */
const STORAGE_KEY = 'lp.invitation';
export const pendingInvitation = () => sessionStorage.getItem(STORAGE_KEY);
function initialToken(): string | null {
  const fromLink = takeFragmentToken();
  if (fromLink) sessionStorage.setItem(STORAGE_KEY, fromLink);
  return fromLink ?? pendingInvitation();
}

/** B-01 "Accept invitation" (`/accept-invitation#token=…`): business, category icon and role. */
export function AcceptInvitation() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [token] = useState(initialToken);
  const me = useMe();
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [created, setCreated] = useState(false);

  const preview = useQuery({
    queryKey: ['invitation', token, i18n.language],
    queryFn: () => api<InvitationPreview>('/invitations/inspect', { method: 'POST', body: { token, locale: i18n.language } }),
    enabled: !!token,
    retry: false,
  });
  const accept = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<{ tenantSlug: string }>('/invitations/accept', { method: 'POST', body: { token, locale: i18n.language, ...body } }),
    onSuccess: async (r) => {
      sessionStorage.removeItem(STORAGE_KEY);
      if (me.data) {
        await qc.invalidateQueries({ queryKey: keys.me });
        void navigate(`/t/${r.tenantSlug}`, { replace: true });
      } else {
        setCreated(true);
      }
    },
  });
  const signOut = useMutation({
    mutationFn: () => api('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      setCsrfToken(null);
      qc.setQueryData(keys.me, null);
      void navigate('/sign-in');
    },
  });

  if (!token) {
    return (
      <AuthLayout title={t('invitation.title')}>
        <Alert tone="danger">{t('errors.INVITATION_INVALID')}</Alert>
      </AuthLayout>
    );
  }
  if (preview.isPending || me.isPending) {
    return (
      <AuthLayout title={t('invitation.title')}>
        <Spinner label={t('common.loading')} />
      </AuthLayout>
    );
  }
  if (preview.isError) {
    return (
      <AuthLayout title={t('invitation.title')}>
        <Alert tone="danger">{errorMessage(t, preview.error)}</Alert>
      </AuthLayout>
    );
  }
  const inv = preview.data;
  const user = me.data?.user;
  const mismatch = (user && user.email.toLowerCase() !== inv.email.toLowerCase()) || isApiError(accept.error, 'EMAIL_MISMATCH');

  return (
    <AuthLayout title={t('invitation.title')}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <CategoryIcon iconKey={inv.category.iconKey} className="size-10 text-brand-600" />
          <div>
            <p className="text-lg font-semibold">{inv.tenantName}</p>
            <p className="text-sm text-neutral-500">{inv.category.name}</p>
          </div>
        </div>
        <p>{t('invitation.body', { role: t(`roles.${inv.role}`) })}</p>
        <p className="text-sm text-neutral-500" dir="ltr">
          {inv.email}
        </p>

        {created ? (
          <>
            <Alert tone="success">{t('invitation.accountCreated')}</Alert>
            <Link to="/sign-in" className="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-600 px-4 font-medium text-white">
              {t('auth.signIn.submit')}
            </Link>
          </>
        ) : mismatch ? (
          <>
            <Alert tone="warning">{t('invitation.mismatch', { email: user?.email ?? '' })}</Alert>
            <Button disabled={signOut.isPending} onClick={() => signOut.mutate()}>
              {t('invitation.signOutContinue')}
            </Button>
          </>
        ) : user ? (
          <>
            {accept.isError ? <Alert tone="danger">{errorMessage(t, accept.error)}</Alert> : null}
            <Button disabled={accept.isPending} onClick={() => accept.mutate({})}>
              {t('invitation.join')}
            </Button>
          </>
        ) : inv.accountExists || isApiError(accept.error, 'UNAUTHENTICATED') ? (
          <>
            <p>{t('invitation.signInFirst')}</p>
            <Link to="/sign-in" className="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-600 px-4 font-medium text-white">
              {t('auth.signIn.submit')}
            </Link>
          </>
        ) : (
          <form
            className="flex flex-col gap-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (fullName.trim() && password) accept.mutate({ fullName: fullName.trim(), password });
            }}
          >
            <p>{t('invitation.createAccount')}</p>
            {accept.isError ? (
              <Alert tone="danger">
                {isApiError(accept.error, 'VALIDATION_FAILED') && accept.error.body.errors?.some((x) => x.path === 'password')
                  ? t(`validation.${accept.error.body.errors.find((x) => x.path === 'password')!.code}`, { defaultValue: t('validation.invalid') })
                  : errorMessage(t, accept.error)}
              </Alert>
            ) : null}
            <Field id="inv-name" label={t('fields.fullName')}>
              <Input id="inv-name" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </Field>
            <Field id="inv-password" label={t('fields.password')} hint={t('auth.register.passwordHint')}>
              <Input id="inv-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Button type="submit" disabled={!fullName.trim() || !password || accept.isPending}>
              {t('invitation.join')}
            </Button>
          </form>
        )}
      </div>
    </AuthLayout>
  );
}
