import { Alert, Button, Dialog, Field, Input, LanguageSwitcher, PerkorvaLogo, Spinner, ThemeToggle } from '@lp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, NavLink, Outlet, useNavigate } from 'react-router';
import { platformPermissionsFor, type PlatformPermission } from '@lp/contracts';
import { api, ApiError, errorText, isApiError, setCsrf } from './lib/api.js';

/** A-01 and the console shell (plan §24): platform session with TOTP; navigation by permission. */
export interface Me {
  user: { id: string; email: string; fullName: string };
  platformRoles: ('super_admin' | 'support' | 'billing_admin')[];
  csrfToken: string;
}

/** Client-side mirror of the §6.3 matrix, for navigation only (the API enforces it). */
export const can = (me: Me, p: PlatformPermission) => platformPermissionsFor(me.platformRoles).has(p);
export const canBilling = (me: Me) => can(me, 'platform:billing');
export const canPlans = (me: Me) => can(me, 'platform:plans');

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
  const me = useSession();
  const [f, setF] = useState({ email: '', password: '', totp: '' });
  const login = useMutation({
    mutationFn: () => api<Me & { csrfToken: string }>('/auth/login', { method: 'POST', body: f }),
    onSuccess: async (r) => {
      setCsrf(r.csrfToken);
      await qc.invalidateQueries({ queryKey: ['me'] });
      void navigate('/', { replace: true });
    },
  });
  if (me.isPending) return <Spinner label={t('common.loading')} />;
  if (me.data) return <Navigate to="/" replace />;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-10">
      <div className="overflow-hidden rounded-2xl border border-charcoal/10 bg-white shadow-sm dark:border-white/10 dark:bg-charcoal-soft">
        <div className="h-1.5 w-full bg-gradient-to-r from-brand-600 via-brand-500 to-accent-cyan" aria-hidden="true" />
        <div className="flex flex-col gap-6 p-6 sm:p-7">
          <div className="flex items-center justify-between gap-2">
            <PerkorvaLogo wordmark={t('app.title')} markClassName="size-7 text-brand-600 dark:text-accent-cyan" accentDot />
            <div className="flex items-center gap-2">
              <LanguageSwitcher />
              <ThemeToggle />
            </div>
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
        </div>
      </div>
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
  const m = me.data;
  const nav = [
    { to: '/dashboard', label: t('nav.dashboard'), show: can(m, 'platform:analytics') },
    { to: '/tenants', label: t('nav.tenants'), show: can(m, 'platform:tenants:read') },
    { to: '/subscriptions', label: t('nav.subscriptions'), show: canBilling(m) },
    { to: '/payments', label: t('nav.payments'), show: canBilling(m) },
    { to: '/invoices', label: t('nav.invoices'), show: canBilling(m) },
    { to: '/plans', label: t('nav.plans'), show: canPlans(m) },
    { to: '/categories', label: t('nav.categories'), show: can(m, 'platform:categories') },
    { to: '/loyalty-monitor', label: t('nav.monitor'), show: can(m, 'platform:analytics') },
    { to: '/approvals', label: t('nav.approvals'), show: can(m, 'platform:approvals') },
    { to: '/support', label: t('nav.support'), show: can(m, 'platform:support_actions') },
    { to: '/users', label: t('nav.users'), show: can(m, 'platform:users') },
    { to: '/audit', label: t('nav.audit'), show: can(m, 'platform:audit') },
    { to: '/operations', label: t('nav.operations'), show: can(m, 'platform:wallet_health') },
    { to: '/config', label: t('nav.config'), show: can(m, 'platform:config') },
  ].filter((n) => n.show);
  return (
    <MeContext.Provider value={me.data}>
      <div className="flex min-h-dvh flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 bg-charcoal px-6 py-3 text-offwhite">
          <PerkorvaLogo wordmark={t('app.title')} markClassName="size-7 text-accent-cyan" accentDot />
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-lg bg-white/10 px-2.5 py-1 text-xs text-white/80">
              {me.data.user.email} · {me.data.platformRoles.map((r) => t(`roles.${r}`)).join(', ')}
            </span>
            <LanguageSwitcher />
            <ThemeToggle />
            <button type="button" className="min-h-12 rounded-xl px-3 text-sm text-white/80 transition hover:bg-white/10 hover:text-white" onClick={() => logout.mutate()}>
              {t('nav.signOut')}
            </button>
          </div>
        </header>
        <nav aria-label={t('nav.main')} className="flex gap-1 overflow-x-auto border-b border-charcoal/10 bg-white px-4 py-1.5 dark:border-white/10 dark:bg-charcoal-soft">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              className={({ isActive }) =>
                `min-h-12 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-sm font-medium transition flex items-center ${
                  isActive
                    ? 'bg-brand-50 text-brand-700 dark:bg-white/10 dark:text-accent-cyan'
                    : 'text-neutral-600 hover:bg-charcoal/5 hover:text-charcoal dark:text-neutral-300 dark:hover:bg-white/5 dark:hover:text-white'
                }`
              }
            >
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
