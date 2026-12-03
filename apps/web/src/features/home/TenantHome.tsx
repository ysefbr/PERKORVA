import { Alert, Card } from '@lp/ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { can } from '../../lib/queries.js';
import { useTenantDetails } from '../../lib/outlet.js';

/** Temporary business home until the dashboard (B-03) arrives with visits (P6). */
export function TenantHome() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const limit = (key: string) => {
    const v = d.entitlements.values[key];
    return v === null ? '∞' : typeof v === 'number' ? String(v) : '0';
  };
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('home.welcome', { name: d.tenant.name })}</h1>
      {d.tenant.onboardingStep !== 'done' && d.membership.role === 'owner' ? (
        <Alert tone="info">
          {t('home.finishSetup')}{' '}
          <Link className="underline" to={`/t/${d.tenant.slug}/onboarding`}>
            {t('common.continue')}
          </Link>
        </Alert>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <h2 className="mb-2 font-semibold">{t('home.plan')}</h2>
          <p>{d.entitlements.planCode ?? '—'} · {t(`status.${d.tenant.status}`)}</p>
        </Card>
        <Card>
          <h2 className="mb-2 font-semibold">{t('home.usage')}</h2>
          <p>{t('home.locationsUsage', { used: d.usage.branches, limit: limit('branches_limit') })}</p>
          <p>{t('home.seatsUsage', { used: d.usage.seats, limit: limit('seats_limit') })}</p>
        </Card>
      </div>
      <Card>
        <h2 className="mb-2 font-semibold">{t('home.nextTitle')}</h2>
        <ul className="list-inside list-disc">
          {can(d, 'customers:create') ? (
            <li>
              <Link className="underline" to={`/t/${d.tenant.slug}/customers/new`}>
                {t('home.nextCustomer')}
              </Link>
            </li>
          ) : null}
          {can(d, 'services:manage') ? (
            <li>
              <Link className="underline" to={`/t/${d.tenant.slug}/services`}>
                {t('home.nextServices')}
              </Link>
            </li>
          ) : null}
          {can(d, 'staff:manage') ? (
            <li>
              <Link className="underline" to={`/t/${d.tenant.slug}/team`}>
                {t('home.nextTeam')}
              </Link>
            </li>
          ) : null}
          {can(d, 'tenant:update') ? (
            <li>
              <Link className="underline" to={`/t/${d.tenant.slug}/settings`}>
                {t('home.nextSettings')}
              </Link>
            </li>
          ) : null}
          {can(d, 'branches:manage') ? (
            <li>
              <Link className="underline" to={`/t/${d.tenant.slug}/settings/locations`}>
                {t('home.nextLocations')}
              </Link>
            </li>
          ) : null}
        </ul>
      </Card>
    </div>
  );
}
