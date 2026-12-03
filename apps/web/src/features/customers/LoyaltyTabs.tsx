import { Alert, Badge, Card, ProgressDisplay, Spinner, Tabs } from '@lp/ui';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { api } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import type { CustomerLoyaltyDetail, Progress } from '../../lib/types.js';

/** "3 of 8 washes" — threshold wording (§11.17), never a balance. */
export function progressLabel(t: TFunction, p: Progress): string {
  return t('loyalty.progress', { earned: p.earnedPoints, required: p.requiredPoints, unit: p.requiredPoints === 1 ? p.unitLabelSingular : p.unitLabelPlural, reward: p.rewardText });
}

const STATUS_TONE = { available: 'success', redeemed: 'neutral', expired: 'warning', cancelled: 'danger', active: 'brand', completed: 'success', superseded: 'neutral' } as const;

/** B-07 progress card and the Rewards / Cycles / Ledger tabs; `consent` is the existing consent history. */
export function LoyaltyTabs({ customerId, consent }: { customerId: string; consent: ReactNode }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const [tab, setTab] = useState<'rewards' | 'cycles' | 'ledger' | 'consent'>('rewards');
  const q = useQuery({
    queryKey: ['t', d.tenant.slug, 'customer', customerId, 'loyalty', i18n.language],
    queryFn: () => api<CustomerLoyaltyDetail>(`/t/${d.tenant.slug}/customers/${customerId}/loyalty?locale=${i18n.language}`),
  });
  if (q.isPending) return <Spinner label={t('common.loading')} />;
  if (q.isError) return <Alert tone="danger">{errorMessage(t, q.error)}</Alert>;
  const l = q.data;
  const seq = new Map(l.cycles.map((c) => [c.id, c.sequenceNo]));
  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3">
        <h2 className="font-semibold">{t('loyalty.progressTitle')}</h2>
        {l.progress ? <ProgressDisplay earned={l.progress.earnedPoints} required={l.progress.requiredPoints} label={progressLabel(t, l.progress)} /> : <p className="text-neutral-500">{t('loyalty.none')}</p>}
        {l.rewards.some((r) => r.status === 'available') ? (
          <ul className="flex flex-col gap-1">
            {l.rewards
              .filter((r) => r.status === 'available')
              .map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2">
                  <Badge tone="success">{t('loyalty.rewardStatus.available')}</Badge> {r.text}
                  {r.expiresAt ? <span className="text-sm text-neutral-500">· {t('loyalty.until', { date: formatDate(r.expiresAt, i18n.language) })}</span> : null}
                </li>
              ))}
          </ul>
        ) : null}
      </Card>
      <Tabs
        label={t('loyalty.tabs.label')}
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'rewards', label: t('loyalty.tabs.rewards') },
          { id: 'cycles', label: t('loyalty.tabs.cycles') },
          { id: 'ledger', label: t('loyalty.tabs.ledger') },
          { id: 'consent', label: t('customers.consent.history') },
        ]}
      />
      {tab === 'rewards' ? (
        l.rewards.length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {l.rewards.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                <Badge tone={STATUS_TONE[r.status]}>{t(`loyalty.rewardStatus.${r.status}`)}</Badge>
                <span>{r.text}</span>
                <span className="text-neutral-500">
                  · {t('loyalty.issued', { date: formatDate(r.issuedAt, i18n.language) })}
                  {r.redeemedAt ? ` · ${t('loyalty.redeemedOn', { date: formatDate(r.redeemedAt, i18n.language) })}` : ''}
                  {r.cancelKind === 'recalculation' ? ` · ${t('loyalty.cancelledRecalc')}` : r.cancelReason ? ` · ${r.cancelReason}` : ''}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">—</p>
        )
      ) : null}
      {tab === 'cycles' ? (
        <ul className="flex flex-col gap-1 text-sm">
          {l.cycles.map((c) => (
            <li key={c.id} className={`flex flex-wrap items-center gap-2 ${c.status === 'superseded' ? 'text-neutral-500 line-through' : ''}`}>
              <strong>#{c.sequenceNo}</strong>
              <Badge tone={STATUS_TONE[c.status]}>{t(`loyalty.cycleStatus.${c.status}`)}</Badge>
              <span dir="ltr">
                {c.earnedPoints}/{c.requiredPoints}
              </span>
              <span className="text-neutral-500">
                · {formatDate(c.startedAt, i18n.language)}
                {c.completedAt ? ` → ${formatDate(c.completedAt, i18n.language)}` : ''}
              </span>
            </li>
          ))}
          {!l.cycles.length ? <li className="text-neutral-500">—</li> : null}
        </ul>
      ) : null}
      {tab === 'ledger' ? (
        <div className="overflow-x-auto">
          <table className="w-full text-start text-sm">
            <thead>
              <tr className="text-neutral-500">
                <th className="py-1 text-start font-medium">{t('loyalty.ledger.when')}</th>
                <th className="py-1 text-start font-medium">{t('loyalty.ledger.type')}</th>
                <th className="py-1 text-start font-medium">{t('loyalty.ledger.cycle')}</th>
                <th className="py-1 text-end font-medium">{t('loyalty.ledger.points')}</th>
              </tr>
            </thead>
            <tbody>
              {l.ledger.map((e) => (
                <tr key={e.id} className="border-t border-neutral-200 dark:border-neutral-700">
                  <td className="py-1">{formatDateTime(e.effectiveAt, i18n.language)}</td>
                  <td className="py-1">
                    {t(`loyalty.ledger.types.${e.type}`)}
                    {e.adjustmentKind ? ` (${t(`loyalty.ledger.kinds.${e.adjustmentKind}`)})` : ''}
                    {e.reason ? <span className="block text-neutral-500">{e.reason}</span> : null}
                  </td>
                  <td className="py-1">#{seq.get(e.cycleId) ?? '?'}</td>
                  <td className={`py-1 text-end font-mono ${e.points < 0 ? 'text-danger-600' : ''}`} dir="ltr">
                    {e.points > 0 ? `+${e.points}` : e.points}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {tab === 'consent' ? consent : null}
    </div>
  );
}
