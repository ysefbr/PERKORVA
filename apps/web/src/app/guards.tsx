import { Alert, Button, CategoryIcon, LanguageSwitcher, PerkorvaLogo, Spinner, ThemeToggle } from '@lp/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation } from 'react-router';
import { useLogout, useMe } from '../lib/queries.js';

/** Boot gate: 401 → sign-in (plan §22 B-00). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <Spinner label={t('common.loading')} />;
  if (me.isError) return <Alert tone="danger">{t('errors.generic')}</Alert>;
  if (!me.data) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

/** Redirects already-authenticated users away from /sign-in and /register straight to their dashboard. */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const me = useMe();
  if (me.isPending) return <Spinner label={t('common.loading')} />;
  if (me.data) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function SignOutButton({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  const logout = useLogout();
  return (
    <Button type="button" variant="secondary" className={className} disabled={logout.isPending} onClick={() => logout.mutate()}>
      {t('nav.signOut')}
    </Button>
  );
}

function AccountHeader() {
  const { t } = useTranslation();
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-charcoal/10 pb-4 dark:border-white/10">
      <PerkorvaLogo wordmark={t('app.title')} markClassName="size-7 text-brand-600 dark:text-accent-cyan" accentDot />
      <div className="flex flex-wrap items-center gap-2">
        <LanguageSwitcher />
        <ThemeToggle />
        <SignOutButton />
      </div>
    </header>
  );
}

/** `/`: no business → create one; one → open it; several → choose (B-00 states). */
export function Home() {
  const { t } = useTranslation();
  const me = useMe();
  const memberships = me.data?.memberships ?? [];
  if (memberships.length === 0) {
    return (
      <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-8 sm:py-12">
        <AccountHeader />
        <h1 className="text-2xl font-semibold">{t('home.noBusiness.title', { name: me.data?.user.fullName })}</h1>
        <p>{t('home.noBusiness.body')}</p>
        <Link to="/onboarding" className="inline-flex min-h-12 items-center justify-center rounded-xl bg-brand-600 px-4 font-medium text-white transition hover:bg-brand-700">
          {t('home.noBusiness.create')}
        </Link>
        <p className="text-sm text-neutral-500">{t('home.noBusiness.invite')}</p>
      </main>
    );
  }
  if (memberships.length === 1) return <Navigate to={`/t/${memberships[0]!.slug}`} replace />;
  return <BusinessChooser />;
}

export function BusinessChooser() {
  const { t } = useTranslation();
  const me = useMe();
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-8 sm:py-12">
      <AccountHeader />
      <h1 className="text-2xl font-semibold">{t('home.choose')}</h1>
      <ul className="flex flex-col gap-2">
        {me.data?.memberships.map((m) => (
          <li key={m.tenantId}>
            <Link to={`/t/${m.slug}`} className="flex min-h-14 items-center justify-between gap-3 rounded-lg border border-neutral-200 px-4 hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800">
              <span className="font-medium">{m.tenantName}</span>
              <span className="text-sm text-neutral-500">
                {t(`roles.${m.role}`)} · {t(`status.${m.tenantStatus}`)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Link to="/onboarding" className="text-brand-600 underline">
        {t('home.noBusiness.create')}
      </Link>
    </main>
  );
}

export function NotFound() {
  const { t } = useTranslation();
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-12">
      <CategoryIcon iconKey="store" className="size-10 text-neutral-400" />
      <h1 className="text-2xl font-semibold">{t('errors.notFoundTitle')}</h1>
      <Link to="/">
        <Button variant="secondary">{t('common.home')}</Button>
      </Link>
    </main>
  );
}
