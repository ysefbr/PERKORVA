import { Alert, Badge, Button, Spinner } from '@lp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { formatDateTime } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can } from '../../lib/queries.js';

interface WalletPass {
  id: string;
  provider: 'apple' | 'google';
  status: 'active' | 'revoked';
  revokedReason: string | null;
  createdAt: string;
  lastUpdatedAt: string;
  upToDate: boolean;
  consecutiveFailures: number;
  lastError: string | null;
  devices: number;
}
interface WalletTab {
  passes: WalletPass[];
  recentUpdates: { passId: string; operation: string; outcome: string; httpStatus: number | null; at: string }[];
}

/** B-07 Wallet tab (§19.5): passes per provider, delivery state, recent updates; "Resync wallet". */
export function CustomerWallet({ customerId, active }: { customerId: string; active: boolean }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const qc = useQueryClient();
  const key = ['t', slug, 'customer', customerId, 'wallet'];
  const q = useQuery({ queryKey: key, queryFn: () => api<WalletTab>(`/t/${slug}/customers/${customerId}/wallet`) });
  const resync = useMutation({
    mutationFn: () => api<{ queued: number }>(`/t/${slug}/customers/${customerId}/wallet/resync`, { method: 'POST', body: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });

  if (q.isPending) return <Spinner label={t('common.loading')} />;
  if (q.isError) return <Alert tone="danger">{errorMessage(t, q.error)}</Alert>;
  const passes = q.data.passes;
  const anyActive = passes.some((p) => p.status === 'active');
  return (
    <section className="flex flex-col gap-3">
      {passes.length === 0 ? <p className="text-sm text-neutral-500">{t('customers.wallet.none')}</p> : null}
      {passes.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-start text-neutral-500">
                <th className="py-1 text-start">{t('customers.wallet.provider')}</th>
                <th className="py-1 text-start">{t('customers.wallet.state')}</th>
                <th className="py-1 text-start">{t('customers.wallet.added')}</th>
                <th className="py-1 text-start">{t('customers.wallet.updated')}</th>
                <th className="py-1 text-start">{t('customers.wallet.devices')}</th>
              </tr>
            </thead>
            <tbody>
              {passes.map((p) => (
                <tr key={p.id} className="border-t border-neutral-200 dark:border-neutral-700">
                  <td className="py-1">{p.provider === 'apple' ? 'Apple Wallet' : 'Google Wallet'}</td>
                  <td className="py-1">
                    {p.status === 'revoked' ? (
                      <Badge tone="neutral">{t(`customers.wallet.revoked.${p.revokedReason ?? 'customer_deactivated'}`)}</Badge>
                    ) : p.upToDate ? (
                      <Badge tone="success">{t('customers.wallet.upToDate')}</Badge>
                    ) : (
                      <Badge tone={p.consecutiveFailures ? 'danger' : 'warning'}>{p.consecutiveFailures ? t('customers.wallet.failing', { n: p.consecutiveFailures }) : t('customers.wallet.pending')}</Badge>
                    )}
                  </td>
                  <td className="py-1">{formatDateTime(p.createdAt, i18n.language)}</td>
                  <td className="py-1">{formatDateTime(p.lastUpdatedAt, i18n.language)}</td>
                  <td className="py-1">{p.provider === 'apple' ? p.devices : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {q.data.recentUpdates.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer">{t('customers.wallet.history')}</summary>
          <ul className="mt-1 flex flex-col gap-1">
            {q.data.recentUpdates.map((u, i) => (
              <li key={i}>
                {formatDateTime(u.at, i18n.language)} · {t(`customers.wallet.op.${u.operation}`)} · {t(`customers.wallet.outcome.${u.outcome}`)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {active && anyActive && can(d, 'wallet:resync') ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" disabled={resync.isPending} onClick={() => resync.mutate()}>
            {t('customers.wallet.resync')}
          </Button>
          {resync.isSuccess ? <span role="status" className="text-sm">{t('customers.wallet.resyncQueued')}</span> : null}
          {resync.isError ? <Alert tone="danger">{errorMessage(t, resync.error)}</Alert> : null}
        </div>
      ) : null}
    </section>
  );
}
