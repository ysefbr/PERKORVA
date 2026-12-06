import { Alert, CategoryIcon, LanguageSwitcher, PerkorvaMark, Spinner, ThemeToggle } from '@lp/ui';
import { LegalLinks } from '@lp/ui';
import i18next from 'i18next';

/** Public website (P15) for the legal links; unset until DEC-02. */
const SITE_URL = import.meta.env.VITE_SITE_URL as string | undefined;
const i18nLocale = () => i18next.language;
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { api, isApiError, setCsrfToken } from '../lib/api.js';
import { can, forgetOtherTenants, useMe, useTenant } from '../lib/queries.js';
import type { TenantDetails } from '../lib/types.js';

/** B-00 app shell for `/t/:slug/*`: header, navigation, tenant switcher, status banner. */
export function Shell() {
  const { slug = '' } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const me = useMe();
  const tenant = useTenant(slug);

  useEffect(() => forgetOtherTenants(qc, slug), [qc, slug]);

  const logout = useMutation({
    mutationFn: () => api('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      setCsrfToken(null);
      qc.clear();
      void navigate('/sign-in', { replace: true });
    },
  });

  if (tenant.isPending) return <Spinner label={t('common.loading')} />;
  if (tenant.isError) {
    if (isApiError(tenant.error, 'TENANT_NOT_FOUND')) return <Navigate to="/" replace />;
    return <Alert tone="danger">{t('errors.generic')}</Alert>;
  }
  const d = tenant.data;
  const inOnboarding = location.pathname.startsWith(`/t/${slug}/onboarding`);
  if (d.tenant.status === 'pending' && d.membership.role === 'owner' && !inOnboarding) return <Navigate to={`/t/${slug}/onboarding`} replace />;

  const nav = [
    { to: `/t/${slug}`, label: t('nav.home'), end: true, show: true },
    { to: `/t/${slug}/scan`, label: t('nav.scan'), end: true, show: can(d, 'qr:resolve') },
    { to: `/t/${slug}/customers`, label: t('nav.customers'), end: false, show: can(d, 'customers:read') },
    { to: `/t/${slug}/visits`, label: t('nav.visits'), end: true, show: can(d, 'visits:read') },
    { to: `/t/${slug}/rewards`, label: t('nav.rewards'), end: true, show: can(d, 'customers:read') },
    { to: `/t/${slug}/loyalty`, label: t('nav.loyalty'), end: true, show: can(d, 'loyalty:read') },
    { to: `/t/${slug}/services`, label: t('nav.services'), end: true, show: can(d, 'catalog:read') },
    { to: `/t/${slug}/team`, label: t('nav.team'), end: true, show: can(d, 'staff:read') },
    { to: `/t/${slug}/settings/locations`, label: t('nav.locations'), end: false, show: can(d, 'branches:manage') },
    { to: `/t/${slug}/settings`, label: t('nav.settings'), end: true, show: can(d, 'tenant:update') },
    { to: `/t/${slug}/audit`, label: t('nav.audit'), end: true, show: can(d, 'audit:read') },
    { to: `/t/${slug}/billing`, label: t('nav.billing'), end: false, show: can(d, 'billing:read') },
  ].filter((n) => n.show && !inOnboarding);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 bg-charcoal px-4 py-3 text-offwhite sm:px-6">
        <div className="flex items-center gap-3">
          {d.tenant.branding.logoUrl ? (
            <img src={d.tenant.branding.logoUrl} alt={d.tenant.name} className="size-10 rounded-xl bg-white/10 object-cover" />
          ) : (
            <div className="flex size-10 items-center justify-center rounded-xl bg-white/10 text-accent-cyan">
              <PerkorvaMark className="size-6" />
            </div>
          )}
          <div>
            <div className="flex items-center gap-2">
              <p className="font-semibold tracking-tight">{d.tenant.name}</p>
              <CategoryIcon iconKey={d.category.iconKey} className="size-4 text-accent-cyan" />
            </div>
            <p className="text-xs text-white/70">{d.category.name}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {(me.data?.memberships.length ?? 0) > 1 ? (
            <select
              aria-label={t('nav.switchBusiness')}
              className="min-h-12 rounded-xl border border-white/20 bg-charcoal-soft px-2.5 text-sm text-offwhite"
              value={slug}
              onChange={(e) => void navigate(`/t/${e.target.value}`)}
            >
              {me.data!.memberships.map((m) => (
                <option key={m.slug} value={m.slug}>
                  {m.tenantName}
                </option>
              ))}
            </select>
          ) : null}
          <LanguageSwitcher />
          <ThemeToggle />
          <button type="button" className="min-h-12 rounded-xl px-3 text-sm text-white/80 transition hover:bg-white/10 hover:text-white" onClick={() => logout.mutate()}>
            {t('nav.signOut')}
          </button>
        </div>
      </header>
      {nav.length > 1 ? (
        <nav aria-label={t('nav.main')} className="flex gap-1 overflow-x-auto border-b border-charcoal/10 bg-white px-3 py-1.5 dark:border-white/10 dark:bg-charcoal-soft">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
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
      ) : null}
      <OfflineBanner />
      <StatusBanner details={d} />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">
        <Outlet context={d} />
      </main>
      <LegalLinks siteUrl={SITE_URL} locale={i18nLocale()} className="mx-auto px-4 pb-4" />
    </div>
  );
}

/** §21.4 "Offline (business app)": a banner; queued changes wait for the network (TanStack networkMode). */
function OfflineBanner() {
  const { t } = useTranslation();
  const online = useSyncExternalStore(
    (cb) => {
      window.addEventListener('online', cb);
      window.addEventListener('offline', cb);
      return () => {
        window.removeEventListener('online', cb);
        window.removeEventListener('offline', cb);
      };
    },
    () => navigator.onLine,
  );
  if (online) return null;
  return (
    <div className="px-4 pt-4">
      <Alert tone="warning">{t('banner.offline')}</Alert>
    </div>
  );
}

function StatusBanner({ details }: { details: TenantDetails }) {
  const { t, i18n } = useTranslation();
  const billing = can(details, 'billing:read') ? <NavLink className="ms-2 font-semibold underline" to={`/t/${details.tenant.slug}/billing`}>{t('banner.payNow')}</NavLink> : null;
  const { status, trialEndsAt } = details.tenant;
  if (status === 'trial' && trialEndsAt) {
    return (
      <div className="px-4 pt-4">
        <Alert tone="info">{t('banner.trial', { date: new Date(trialEndsAt).toLocaleDateString(i18n.language) })}</Alert>
      </div>
    );
  }
  if (status === 'past_due' || status === 'suspended' || status === 'cancelled') {
    return (
      <div className="px-4 pt-4">
        <Alert tone={status === 'past_due' ? 'warning' : 'danger'}>
          {t(`banner.${status}`)}
          {billing}
        </Alert>
      </div>
    );
  }
  return null;
}
