import { Alert, Button, Dialog, Field, Input, LanguageSwitcher, MobileBottomNav, MobileDrawer, PerkorvaLogo, Spinner, ThemeToggle, type MobileLinkRenderer } from '@lp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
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
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const me = useSession();
  // ADR 0022: transfers reported by owners and waiting for a billing admin (count on the Payments item).
  const reports = useQuery({
    queryKey: ['payment-reports', 'summary'],
    queryFn: () => api<{ waiting: number }>('/payment-reports/summary'),
    enabled: !!me.data && canBilling(me.data),
    refetchInterval: 60_000,
  });
  const waiting = reports.data?.waiting ?? 0;
  useEffect(() => setMenuOpen(false), [location.pathname]);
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
    { to: '/dashboard', label: t('nav.dashboard'), show: can(m, 'platform:analytics'), icon: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z' },
    { to: '/tenants', label: t('nav.tenants'), show: can(m, 'platform:tenants:read'), icon: 'M3 21h18M5 21V7l8-4v18M19 21V11l-6-4' },
    { to: '/subscriptions', label: t('nav.subscriptions'), show: canBilling(m), icon: 'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' },
    { to: '/payments', label: waiting ? `${t('nav.payments')} (${waiting})` : t('nav.payments'), show: canBilling(m), icon: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7zM3 10h18' },
    { to: '/invoices', label: t('nav.invoices'), show: canBilling(m), icon: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h6' },
    { to: '/plans', label: t('nav.plans'), show: canPlans(m), icon: 'M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 21 12 17.77 5.82 21 7 14.14 2 9.27l6.91-1.01L12 2z' },
    { to: '/categories', label: t('nav.categories'), show: can(m, 'platform:categories'), icon: 'M4 6h16M4 12h16M4 18h10' },
    { to: '/loyalty-monitor', label: t('nav.monitor'), show: can(m, 'platform:analytics'), icon: 'M22 12h-4l-3 9L9 3l-3 9H2' },
    { to: '/approvals', label: t('nav.approvals'), show: can(m, 'platform:approvals'), icon: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11' },
    { to: '/support', label: t('nav.support'), show: can(m, 'platform:support_actions'), icon: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' },
    { to: '/users', label: t('nav.users'), show: can(m, 'platform:users'), icon: 'M16 19v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M9.5 9a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z' },
    { to: '/audit', label: t('nav.audit'), show: can(m, 'platform:audit'), icon: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' },
    { to: '/operations', label: t('nav.operations'), show: can(m, 'platform:wallet_health'), icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z' },
    { to: '/config', label: t('nav.config'), show: can(m, 'platform:config'), icon: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6' },
  ].filter((n) => n.show);
  const renderMobileLink: MobileLinkRenderer = ({ item, activeClass, inactiveClass, children, onSelect }) => (
    <NavLink
      key={item.to}
      to={item.to}
      onClick={onSelect}
      className={({ isActive }) => (isActive ? activeClass : inactiveClass)}
    >
      {children}
    </NavLink>
  );

  return (
    <MeContext.Provider value={me.data}>
      <div className="flex min-h-dvh flex-col lg:flex-row">
        <aside className="hidden w-64 shrink-0 flex-col border-e border-charcoal/10 bg-white text-charcoal lg:flex dark:border-white/10 dark:bg-charcoal-soft dark:text-offwhite">
          <div className="border-b border-charcoal/10 p-5 dark:border-white/10">
            <PerkorvaLogo wordmark={t('app.title')} markClassName="size-7 text-brand-600 dark:text-accent-cyan" accentDot />
          </div>
          <nav aria-label={t('nav.main')} className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
            {nav.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                className={({ isActive }) =>
                  `flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-600/20 dark:bg-white/10 dark:text-accent-cyan dark:ring-accent-cyan/25'
                      : 'text-neutral-600 hover:bg-charcoal/5 hover:text-charcoal dark:text-white/75 dark:hover:bg-white/5 dark:hover:text-white'
                  }`
                }
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0" aria-hidden="true">
                  <path d={n.icon} />
                </svg>
                <span className="truncate">{n.label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="border-t border-charcoal/10 p-4 text-xs text-neutral-500 dark:border-white/10 dark:text-white/70">
            <p className="truncate font-medium text-charcoal dark:text-white">{me.data.user.email}</p>
            <p className="truncate">{me.data.platformRoles.map((r) => t(`roles.${r}`)).join(', ')}</p>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-charcoal/10 bg-white/95 px-3 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] text-charcoal backdrop-blur sm:px-4 lg:px-6 dark:border-white/10 dark:bg-charcoal-soft/95 dark:text-offwhite">
            <div className="flex min-w-0 flex-1 items-center gap-2 lg:hidden">
              {nav.length > 0 ? (
                <button
                  type="button"
                  aria-label={t('nav.menu')}
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen(true)}
                  className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-charcoal/10 transition hover:bg-charcoal/5 dark:border-white/10 dark:hover:bg-white/10"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-5" aria-hidden="true">
                    <path d="M4 7h16M4 12h16M4 17h16" />
                  </svg>
                </button>
              ) : null}
              <PerkorvaLogo wordmark={t('app.title')} markClassName="size-6 text-brand-600 dark:text-accent-cyan" accentDot />
            </div>
            <span className="hidden text-xs font-semibold uppercase tracking-widest text-neutral-500 lg:inline dark:text-neutral-400">
              {me.data.platformRoles.map((r) => t(`roles.${r}`)).join(' · ')}
            </span>
            <div className="flex shrink-0 items-center gap-2">
              <LanguageSwitcher />
              <ThemeToggle />
              <button
                type="button"
                className={`${nav.length > 0 ? 'hidden lg:inline-flex' : 'inline-flex'} min-h-11 items-center rounded-xl px-3 text-sm font-medium opacity-80 transition hover:bg-current/10 hover:opacity-100`}
                onClick={() => logout.mutate()}
              >
                {t('nav.signOut')}
              </button>
            </div>
          </header>

          {nav.length > 0 ? (
            <MobileDrawer
              open={menuOpen}
              onClose={() => setMenuOpen(false)}
              title={<PerkorvaLogo wordmark={t('app.title')} markClassName="size-6 text-brand-600 dark:text-accent-cyan" accentDot />}
              closeLabel={t('common.close')}
              navLabel={t('nav.main')}
              items={nav}
              renderLink={renderMobileLink}
              footer={
                <div className="flex flex-col gap-3">
                  <div className="text-xs text-neutral-500 dark:text-white/70">
                    <p className="truncate font-medium text-charcoal dark:text-white">{me.data.user.email}</p>
                    <p className="truncate">{me.data.platformRoles.map((r) => t(`roles.${r}`)).join(', ')}</p>
                  </div>
                  <button
                    type="button"
                    className="flex min-h-12 w-full cursor-pointer items-center justify-center rounded-xl border border-charcoal/15 px-3 text-base font-medium transition hover:bg-charcoal/5 dark:border-white/15 dark:hover:bg-white/10"
                    onClick={() => {
                      setMenuOpen(false);
                      logout.mutate();
                    }}
                  >
                    {t('nav.signOut')}
                  </button>
                </div>
              }
            />
          ) : null}

          <main className={`mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6 sm:py-6 ${nav.length > 0 ? 'pb-24 lg:pb-6' : ''}`}>
            {nav.length ? <Outlet /> : <Alert tone="info">{t('app.noScreens')}</Alert>}
          </main>
          {nav.length > 0 ? (
            <MobileBottomNav
              items={nav}
              renderLink={renderMobileLink}
              onMenuOpen={() => setMenuOpen(true)}
              menuLabel={t('nav.menu')}
              navLabel={t('nav.main')}
            />
          ) : null}
        </div>
      </div>
    </MeContext.Provider>
  );
}
