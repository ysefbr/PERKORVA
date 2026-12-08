import { Alert, CategoryIcon, LanguageSwitcher, LegalLinks, MobileBottomNav, MobileDrawer, PerkorvaMark, Spinner, ThemeToggle, type MobileLinkRenderer } from '@lp/ui';
import i18next from 'i18next';

/** Public website (P15) for the legal links; unset until DEC-02. */
const SITE_URL = import.meta.env.VITE_SITE_URL as string | undefined;
const i18nLocale = () => i18next.language;
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { isApiError } from '../lib/api.js';
import { can, forgetOtherTenants, useLogout, useMe, useTenant } from '../lib/queries.js';
import type { TenantDetails } from '../lib/types.js';
import { shellMode } from './shell-mode.js';

/** B-00 app shell for `/t/:slug/*`: header, navigation, tenant switcher, status banner. */
export function Shell() {
  const { slug = '' } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const me = useMe();
  const tenant = useTenant(slug);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => forgetOtherTenants(qc, slug), [qc, slug]);
  useEffect(() => setMenuOpen(false), [location.pathname, slug]);

  const logout = useLogout();

  if (tenant.isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <Spinner label={t('common.loading')} />
      </div>
    );
  }
  if (tenant.isError) {
    if (isApiError(tenant.error, 'TENANT_NOT_FOUND')) return <Navigate to="/" replace />;
    // Never a dead end: retry, go to another business, or sign out.
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border border-charcoal/10 bg-white p-6 text-center dark:border-white/10 dark:bg-charcoal-soft">
          <PerkorvaMark className="size-8 text-brand-600 dark:text-accent-cyan" />
          <p role="alert">{t('banner.loadFailed')}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="inline-flex min-h-11 items-center rounded-xl bg-brand-600 px-4 text-sm font-medium text-white transition hover:bg-brand-700 disabled:opacity-60" disabled={tenant.isFetching} onClick={() => void tenant.refetch()}>
              {t('common.retry')}
            </button>
            <Link to="/businesses" className="inline-flex min-h-11 items-center rounded-xl border border-charcoal/15 px-4 text-sm font-medium transition hover:bg-charcoal/5 dark:border-white/15 dark:hover:bg-white/10">
              {t('banner.myBusinesses')}
            </Link>
            <button type="button" className="inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-medium opacity-80 transition hover:bg-current/10 hover:opacity-100" onClick={() => logout.mutate()}>
              {t('nav.signOut')}
            </button>
          </div>
        </div>
      </div>
    );
  }
  const d = tenant.data;
  const mode = shellMode(location.pathname, slug, d.tenant.status, d.membership.role);
  if (mode.toOnboarding) return <Navigate to={`/t/${slug}/onboarding`} replace />;

  const nav = [
    { to: `/t/${slug}`, label: t('nav.home'), end: true, show: true, icon: 'M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z' },
    { to: `/t/${slug}/scan`, label: t('nav.scan'), end: true, show: can(d, 'qr:resolve'), icon: 'M4 7V4h3M17 4h3v3M4 17v3h3M17 20h3v-3M8 12h8' },
    { to: `/t/${slug}/customers`, label: t('nav.customers'), end: false, show: can(d, 'customers:read'), icon: 'M16 19v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M9.5 9a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM21 19v-2a3.5 3.5 0 0 0-2.5-3.35M16 3.13a3.5 3.5 0 0 1 0 6.74' },
    { to: `/t/${slug}/visits`, label: t('nav.visits'), end: true, show: can(d, 'visits:read'), icon: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11' },
    { to: `/t/${slug}/rewards`, label: t('nav.rewards'), end: true, show: can(d, 'customers:read'), icon: 'M20 12v10H4V12M2 7h20v5H2V7zM12 22V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z' },
    { to: `/t/${slug}/loyalty`, label: t('nav.loyalty'), end: true, show: can(d, 'loyalty:read'), icon: 'M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 21 12 17.77 5.82 21 7 14.14 2 9.27l6.91-1.01L12 2z' },
    { to: `/t/${slug}/services`, label: t('nav.services'), end: true, show: can(d, 'catalog:read'), icon: 'M4 6h16M4 12h16M4 18h10' },
    { to: `/t/${slug}/team`, label: t('nav.team'), end: true, show: can(d, 'staff:read'), icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21v-1a6 6 0 0 1 12 0v1' },
    { to: `/t/${slug}/settings/locations`, label: t('nav.locations'), end: false, show: can(d, 'branches:manage'), icon: 'M12 21s7-5.33 7-11a7 7 0 1 0-14 0c0 5.67 7 11 7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z' },
    { to: `/t/${slug}/settings`, label: t('nav.settings'), end: true, show: can(d, 'tenant:update'), icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.78 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z' },
    { to: `/t/${slug}/audit`, label: t('nav.audit'), end: true, show: can(d, 'audit:read'), icon: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h6' },
    { to: `/t/${slug}/billing`, label: t('nav.billing'), end: false, show: can(d, 'billing:read'), icon: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7zM3 10h18' },
  ].filter((n) => n.show && !mode.hideNav);

  const brandBlock = (
    <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
      {d.tenant.branding.logoUrl ? (
        <img src={d.tenant.branding.logoUrl} alt={d.tenant.name} className="size-9 shrink-0 rounded-xl border border-charcoal/10 bg-offwhite object-cover sm:size-10 dark:border-white/15 dark:bg-white/10" />
      ) : (
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 sm:size-10 dark:bg-white/10 dark:text-accent-cyan">
          <PerkorvaMark className="size-5 sm:size-6" />
        </div>
      )}
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <p className="truncate font-semibold tracking-tight">{d.tenant.name}</p>
          <CategoryIcon iconKey={d.category.iconKey} className="size-3.5 shrink-0 text-brand-600 dark:text-accent-cyan" />
        </div>
        <p className="truncate text-xs text-neutral-500 dark:text-white/65">{d.category.name}</p>
      </div>
    </div>
  );

  const renderMobileLink: MobileLinkRenderer = ({ item, activeClass, inactiveClass, children, onSelect }) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.end ?? false}
      onClick={onSelect}
      className={({ isActive }) => (isActive ? activeClass : inactiveClass)}
    >
      {children}
    </NavLink>
  );

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      {nav.length > 1 ? (
        <aside className="hidden w-64 shrink-0 flex-col border-e border-charcoal/10 bg-white text-charcoal lg:flex dark:border-white/10 dark:bg-charcoal-soft dark:text-offwhite">
          <div className="border-b border-charcoal/10 p-5 dark:border-white/10">{brandBlock}</div>
          <nav aria-label={t('nav.main')} className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
            {nav.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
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
          {(me.data?.memberships.length ?? 0) > 1 ? (
            <div className="border-t border-charcoal/10 p-3 dark:border-white/10">
              <select
                aria-label={t('nav.switchBusiness')}
                className="min-h-11 w-full rounded-xl border border-charcoal/15 bg-offwhite px-3 text-sm text-charcoal dark:border-white/15 dark:bg-charcoal dark:text-offwhite"
                value={slug}
                onChange={(e) => void navigate(`/t/${e.target.value}`)}
              >
                {me.data!.memberships.map((m) => (
                  <option key={m.slug} value={m.slug}>
                    {m.tenantName}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </aside>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar (mobile drawer trigger + brand + utilities) */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-charcoal/10 bg-white/95 px-3 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] text-charcoal backdrop-blur sm:px-4 lg:px-6 dark:border-white/10 dark:bg-charcoal-soft/95 dark:text-offwhite">
          <div className="flex min-w-0 flex-1 items-center gap-2 lg:hidden">
            {nav.length > 1 ? (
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
            {brandBlock}
          </div>
          <div className="hidden items-center gap-2 lg:flex">
            {nav.length <= 1 ? brandBlock : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {can(d, 'qr:resolve') && !mode.hideNav ? (
              <NavLink
                to={`/t/${slug}/scan`}
                className="hidden min-h-10 items-center gap-2 rounded-xl bg-brand-600 px-3.5 text-sm font-medium text-white shadow-xs transition hover:bg-brand-700 sm:inline-flex"
              >
                {t('nav.scan')}
              </NavLink>
            ) : null}
            <LanguageSwitcher />
            <ThemeToggle />
            <button
              type="button"
              className={`${nav.length > 1 ? 'hidden lg:inline-flex' : 'inline-flex'} min-h-11 items-center rounded-xl px-3 text-sm font-medium opacity-80 transition hover:bg-current/10 hover:opacity-100`}
              onClick={() => logout.mutate()}
            >
              {t('nav.signOut')}
            </button>
          </div>
        </header>

        {nav.length > 1 ? (
          <MobileDrawer
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            title={brandBlock}
            closeLabel={t('common.close')}
            navLabel={t('nav.main')}
            items={nav}
            renderLink={renderMobileLink}
            footer={
              <div className="flex flex-col gap-2">
                {(me.data?.memberships.length ?? 0) > 1 ? (
                  <select
                    aria-label={t('nav.switchBusiness')}
                    className="min-h-12 w-full rounded-xl border border-charcoal/15 bg-offwhite px-3 text-base text-charcoal dark:border-white/15 dark:bg-charcoal dark:text-offwhite"
                    value={slug}
                    onChange={(e) => {
                      setMenuOpen(false);
                      void navigate(`/t/${e.target.value}`);
                    }}
                  >
                    {me.data!.memberships.map((m) => (
                      <option key={m.slug} value={m.slug}>
                        {m.tenantName}
                      </option>
                    ))}
                  </select>
                ) : null}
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

        <OfflineBanner />
        <StatusBanner details={d} />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 sm:px-6 sm:py-6">
          <Outlet context={d} />
        </main>
        <LegalLinks
          siteUrl={SITE_URL}
          locale={i18nLocale()}
          className={`mx-auto px-4 ${nav.length > 1 ? 'pb-24 lg:pb-6' : 'pb-6'}`}
        />
        {nav.length > 1 ? (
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
    // A slim line, not a card: the trial is good news, it should not push the page down.
    return (
      <div className="border-b border-brand-600/15 bg-brand-50 px-4 py-1.5 text-center text-sm text-brand-700 dark:border-accent-cyan/20 dark:bg-white/5 dark:text-offwhite">
        {t('banner.trial', { date: new Date(trialEndsAt).toLocaleDateString(i18n.language) })}
        {can(details, 'billing:read') ? (
          <NavLink className="ms-2 font-semibold underline" to={`/t/${details.tenant.slug}/billing`}>
            {t('banner.choosePlan')}
          </NavLink>
        ) : null}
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
