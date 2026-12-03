import { Alert, Button, Checkbox, Dialog, Field, Input, Skeleton, Tabs } from '@lp/ui';
import { formatMillimes } from '@lp/contracts/money';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, isApiError, newIdempotencyKey } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { formatDate } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can, useInvalidateTenant } from '../../lib/queries.js';
import type { RewardRow } from '../../lib/types.js';
import { RedeemDialog } from '../visits/RedeemDialog.js';

/** B-11 Rewards (`/t/:slug/rewards`): Available · Redeemed · Expired · Cancelled; Redeem and Cancel. */
const STATUSES = ['available', 'redeemed', 'expired', 'cancelled'] as const;

function CancelDialog({ reward, onClose }: { reward: RewardRow; onClose: () => void }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const key = useRef(newIdempotencyKey());
  const [reason, setReason] = useState('');
  const cancel = useMutation({
    mutationFn: () => api(`/t/${d.tenant.slug}/rewards/${reward.id}/cancel`, { method: 'POST', headers: { 'Idempotency-Key': key.current }, body: { reason: reason.trim() } }),
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  });
  return (
    <Dialog title={t('rewardsPage.cancelTitle')} onClose={onClose}>
      <p>{reward.text}</p>
      <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('rewardsPage.cancelBody')}</p>
      <Field id="rc-reason" label={t('customers.reason')} hint={t('customers.reasonHint')}>
        <Input id="rc-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {cancel.isError ? <Alert tone="danger">{isApiError(cancel.error, 'REWARD_NOT_AVAILABLE') ? t('redeem.notAvailable') : errorMessage(t, cancel.error)}</Alert> : null}
      <div className="flex gap-3">
        <Button variant="danger" disabled={reason.trim().length < 3 || cancel.isPending} onClick={() => cancel.mutate()}>
          {t('rewardsPage.cancel')}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
    </Dialog>
  );
}

export function Rewards() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('available');
  const [expiring, setExpiring] = useState(false);
  const [dialog, setDialog] = useState<{ kind: 'redeem' | 'cancel'; reward: RewardRow } | null>(null);
  const list = useQuery({
    queryKey: ['t', slug, 'rewards', status, expiring, i18n.language],
    queryFn: () => api<{ items: RewardRow[] }>(`/t/${slug}/rewards?status=${status}&limit=100&locale=${i18n.language}${expiring && status === 'available' ? '&expiringWithinDays=7' : ''}`),
  });
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('nav.rewards')}</h1>
      <Tabs label={t('nav.rewards')} value={status} onChange={setStatus} tabs={STATUSES.map((s) => ({ id: s, label: t(`loyalty.rewardStatus.${s}`) }))} />
      {status === 'available' ? <Checkbox label={t('rewardsPage.expiringSoon')} checked={expiring} onChange={(e) => setExpiring(e.target.checked)} /> : null}
      {list.isPending ? <Skeleton className="h-40" /> : null}
      {list.isError ? <Alert tone="danger">{errorMessage(t, list.error)}</Alert> : null}
      {list.isSuccess && !list.data.items.length ? <p className="text-neutral-500">{t('rewardsPage.empty')}</p> : null}
      <ul className="flex flex-col divide-y divide-neutral-200 rounded-xl border border-neutral-200 dark:divide-neutral-700 dark:border-neutral-700">
        {list.data?.items.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div>
              <p className="font-medium">{r.text}</p>
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                <Link className="underline" to={`/t/${slug}/customers/${r.customerId}`}>
                  {r.customerName ?? t('customers.anonymized')}
                </Link>
                {' · '}
                {t('loyalty.issued', { date: formatDate(r.issuedAt, i18n.language) })}
                {r.status === 'available' && r.expiresAt ? ` · ${t('loyalty.until', { date: formatDate(r.expiresAt, i18n.language) })}` : ''}
                {r.redeemedAt ? ` · ${t('loyalty.redeemedOn', { date: formatDate(r.redeemedAt, i18n.language) })}` : ''}
                {r.redeemedValueMinor !== null ? <span dir="ltr"> · {formatMillimes(r.redeemedValueMinor, i18n.language, r.currency ?? d.tenant.currency)}</span> : null}
                {r.redeemedByName ? ` · ${r.redeemedByName}` : ''}
                {r.redeemedBranchName ? ` · ${r.redeemedBranchName}` : ''}
                {r.cancelReason ? ` · “${r.cancelReason}”` : ''}
              </p>
            </div>
            {r.status === 'available' ? (
              <span className="flex gap-2">
                {can(d, 'rewards:redeem') ? <Button onClick={() => setDialog({ kind: 'redeem', reward: r })}>{t('visit.redeem')}</Button> : null}
                {can(d, 'rewards:cancel') ? (
                  <Button variant="secondary" onClick={() => setDialog({ kind: 'cancel', reward: r })}>
                    {t('rewardsPage.cancel')}
                  </Button>
                ) : null}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {dialog?.kind === 'redeem' ? <RedeemDialog reward={dialog.reward} customerName={dialog.reward.customerName} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'cancel' ? <CancelDialog reward={dialog.reward} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}
