import { Alert, Button, Dialog, Field, Input, LanguageSwitcher, Spinner } from '@lp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, NavLink, Outlet, useNavigate } from 'react-router';
import { api, ApiError, errorText, isApiError, setCsrf } from './lib/api.js';

/** A-01 and the console shell (plan §24): platform session with TOTP; navigation by permission. */
export interface Me {
  user: { id: string; email: string; fullName: string };
  platformRoles: ('super_admin' | 'support' | 'billing_admin')[];
  csrfToken: string;
}

const BILLING_ROLES = ['super_admin', 'billing_admin'];
export const canBilling = (me: Me) => me.platformRoles.some((r) => BILLING_ROLES.includes(r));
export const canPlans = (me: Me) => me.platformRoles.includes('super_admin');

const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext)!;

export function useSession() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const me = await api<Me>('/auth/me');
      setCsrf(me.csrfToken);
      return me;
    },
    retry: false,
    staleTime: 60_000,
  });
}

export function SignIn() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [f, setF] = useState({ email: '', password: '', totp: '' });
  const login = useMutation({
    mutationFn: () => api<Me & { csrfToken: string }>('/auth/login', { method: 'POST', body: f }),
    onSuccess: async (r) => {
      setCsrf(r.csrfToken);
      await qc.invalidateQueries({ queryKey: ['me'] });
      void navigate('/', { replace: true });
    },
  });
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t('app.title')}</h1>
        <LanguageSwitcher />
      </div>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          login.mutate();
        }}
      >
        {login.isError ? <Alert tone="danger">{errorText(t, login.error)}</Alert> : null}
        <Field id="email" label={t('signIn.email')}>
          <Input id="email" type="email" autoComplete="username" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field id="password" label={t('signIn.password')}>
          <Input id="password" type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
        <Field id="totp" label={t('signIn.totp')}>
          <Input id="totp" inputMode="numeric" autoComplete="one-time-code" value={f.totp} onChange={(e) => setF({ ...f, totp: e.target.value.trim() })} />
        </Field>
        <Button type="submit" disabled={login.isPending || !f.email || !f.password || f.totp.length < 6}>
          {t('signIn.submit')}
        </Button>
      </form>
    </main>
  );
}

/** Password + TOTP within the last 10 minutes for refunds and price changes (§6.4). */
function ReauthDialog({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const confirm = useMutation({ mutationFn: () => api('/auth/reauthenticate', { method: 'POST', body: { password, totp } }), onSuccess: onDone });
  return (
    <Dialog title={t('reauth.title')} onClose={onCancel}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          confirm.mutate();
        }}
      >
        <p className="text-sm">{t('reauth.body')}</p>
        {confirm.isError ? <Alert tone="danger">{errorText(t, confirm.error)}</Alert> : null}
        <Field id="ra-password" label={t('signIn.password')}>
          <Input id="ra-password" type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field id="ra-totp" label={t('signIn.totp')}>
          <Input id="ra-totp" inputMode="numeric" value={totp} onChange={(e) => setTotp(e.target.value.trim())} />
        </Field>
        <div className="flex gap-3">
          <Button type="submit" disabled={!password || totp.length < 6 || confirm.isPending}>
            {t('common.confirm')}
          </Button>
          <Button variant="secondary" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export const REAUTH_CANCELLED = 'REAUTH_CANCELLED';

/** run(fn): on 401 REAUTH_REQUIRED asks for password + TOTP, then retries once. */
export function useReauth(): { run: <T>(fn: () => Promise<T>) => Promise<T>; dialog: ReactNode } {
  const [pending, setPending] = useState<{ resolve: () => void; reject: (e: unknown) => void } | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (!isApiError(e, 'REAUTH_REQUIRED')) throw e;
      await new Promise<void>((resolve, reject) => setPending({ resolve, reject }));
      return fn();
    }
  }, []);
  const dialog = pending ? (
    <ReauthDialog
      onDone={() => {
        pending.resolve();
        setPending(null);
      }}
      onCancel={() => {
        pending.reject(new ApiError(0, REAUTH_CANCELLED, {}));
        setPending(null);
      }}
    />
  ) : null;
  return { run, dialog };
}

export function Shell() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const me = useSession();
  const logout = useMutation({
    mutationFn: () => api('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      setCsrf(null);
      qc.clear();
      void navigate('/sign-in', { replace: true });
    },
  });
  if (me.isPending) return <Spinner label={t('common.loading')} />;
  if (me.isError) return <Navigate to="/sign-in" replace />;
  const nav = [
    { to: '/subscriptions', label: t('nav.subscriptions'), show: canBilling(me.data) },
    { to: '/payments', label: t('nav.payments'), show: canBilling(me.data) },
    { to: '/invoices', label: t('nav.invoices'), show: canBilling(me.data) },
    { to: '/plans', label: t('nav.plans'), show: canPlans(me.data) },
  ].filter((n) => n.show);
  return (
    <MeContext.Provider value={me.data}>
      <div className="flex min-h-dvh flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-6 py-3 dark:border-neutral-700">
          <p className="font-semibold">{t('app.title')}</p>
          <div className="flex items-center gap-3">
            <span className="text-sm text-neutral-500">
              {me.data.user.email} · {me.data.platformRoles.map((r) => t(`roles.${r}`)).join(', ')}
            </span>
            <LanguageSwitcher />
            <button type="button" className="min-h-12 px-2 text-sm underline" onClick={() => logout.mutate()}>
              {t('nav.signOut')}
            </button>
          </div>
        </header>
        <nav aria-label={t('nav.main')} className="flex gap-1 border-b border-neutral-200 px-4 dark:border-neutral-700">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} className={({ isActive }) => `min-h-12 px-3 py-3 ${isActive ? 'border-b-2 border-brand-600 font-semibold' : ''}`}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-6">
          {nav.length ? <Outlet /> : <Alert tone="info">{t('app.noScreens')}</Alert>}
        </main>
      </div>
    </MeContext.Provider>
  );
}
