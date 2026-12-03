import { Alert, Button, Dialog, Field, Input, Select } from '@lp/ui';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, isApiError, newIdempotencyKey } from '../../lib/api.js';
import { useCurrentBranch } from '../../lib/branch.js';
import { errorMessage } from '../../lib/forms.js';
import { formatDate, inputToMillimes } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { useInvalidateTenant } from '../../lib/queries.js';

/**
 * B-10 Reward redemption (rewards:redeem): reward text, customer, expiry, location, optional value
 * given and note → POST /redeem (IK). Full-panel success; REWARD_EXPIRED is committed server-side,
 * so the screens refresh to show it expired.
 */
export function RedeemDialog({ reward, customerName, onClose }: { reward: { id: string; text: string; expiresAt: string | null }; customerName: string | null; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const branch = useCurrentBranch();
  const key = useRef(newIdempotencyKey());
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [branchId, setBranchId] = useState<string | null>(null);
  const valueMinor = inputToMillimes(value);
  const redeem = useMutation({
    mutationFn: () =>
      api(`/t/${d.tenant.slug}/rewards/${reward.id}/redeem?locale=${i18n.language}`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key.current },
        body: { branchId: branchId ?? branch.branchId, ...(valueMinor ? { redeemedValueMinor: valueMinor } : {}), ...(note.trim() ? { note: note.trim() } : {}) },
      }),
    onSettled: () => invalidate(),
  });

  if (redeem.isSuccess) {
    return (
      <Dialog title={t('redeem.done')} onClose={onClose}>
        <p className="text-lg">🎁 {t('redeem.apply', { reward: reward.text })}</p>
        <Button onClick={onClose}>{t('common.close')}</Button>
      </Dialog>
    );
  }
  const err = redeem.error;
  return (
    <Dialog title={t('redeem.title')} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valueMinor !== undefined) redeem.mutate();
        }}
      >
        <div>
          <p className="text-lg font-semibold">{reward.text}</p>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            {customerName ?? '—'}
            {reward.expiresAt ? ` · ${t('redeem.until', { date: formatDate(reward.expiresAt, i18n.language) })}` : ''}
          </p>
        </div>
        {err ? (
          <Alert tone={isApiError(err, 'REWARD_EXPIRED') ? 'warning' : 'danger'}>
            {isApiError(err, 'REWARD_EXPIRED') ? t('redeem.expired') : isApiError(err, 'REWARD_NOT_AVAILABLE') ? t('redeem.notAvailable') : errorMessage(t, err)}
          </Alert>
        ) : null}
        {branch.branches.length > 1 ? (
          <Field id="rd-branch" label={t('visit.location')}>
            <Select id="rd-branch" value={branchId ?? branch.branchId ?? ''} onChange={(e) => setBranchId(e.target.value)}>
              {branch.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field id="rd-value" label={t('redeem.value', { currency: d.tenant.currency })} hint={t('redeem.valueHint')} error={valueMinor === undefined ? t('services.priceInvalid') : undefined}>
          <Input id="rd-value" inputMode="decimal" dir="ltr" value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
        <Field id="rd-note" label={t('redeem.note')}>
          <Input id="rd-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex gap-3">
          <Button type="submit" disabled={redeem.isPending || isApiError(err, 'REWARD_EXPIRED') || isApiError(err, 'REWARD_NOT_AVAILABLE') || !(branchId ?? branch.branchId)}>
            {t('redeem.submit')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
