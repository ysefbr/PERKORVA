import { Alert, Button, Checkbox, Dialog, Field, Input, Select, Skeleton } from '@lp/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, isApiError, newIdempotencyKey } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { inputToMillimes, millimesToInput } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { useInvalidateTenant } from '../../lib/queries.js';
import { isCancelled, useReauth } from '../../lib/reauth.js';
import type { Visit, VoidPreview } from '../../lib/types.js';

/**
 * B-09 dialogs: void with preview (§11.9), partial refund (§11.16 #5) and manual adjustment (T4).
 * Each confirmation keeps one Idempotency-Key for its retries.
 */
export function VoidDialog({ visit, onClose }: { visit: Pick<Visit, 'id' | 'points'>; onClose: () => void }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const key = useRef(newIdempotencyKey());
  const [reason, setReason] = useState('');
  const [ack, setAck] = useState(false);
  const preview = useQuery({ queryKey: ['t', d.tenant.slug, 'void-preview', visit.id], queryFn: () => api<VoidPreview>(`/t/${d.tenant.slug}/visits/${visit.id}/void-preview`), staleTime: 0, retry: false });
  const doVoid = useMutation({
    mutationFn: () => api(`/t/${d.tenant.slug}/visits/${visit.id}/void`, { method: 'POST', headers: { 'Idempotency-Key': key.current }, body: { reason: reason.trim(), acknowledgeSettled: ack } }),
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  });
  const p = preview.data;
  return (
    <Dialog title={t('void.title')} onClose={onClose}>
      {preview.isPending ? <Skeleton className="h-24" /> : null}
      {preview.isError ? <Alert tone="danger">{errorMessage(t, preview.error)}</Alert> : null}
      {p ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            doVoid.mutate();
          }}
        >
          <Alert tone={p.case === 'C' ? 'warning' : 'info'}>
            <p>{t(`void.case.${p.case}`)}</p>
            {p.progressAfter ? <p className="mt-1 text-sm">{t('void.progressAfter', { earned: p.progressAfter.earnedPoints, required: p.progressAfter.requiredPoints })}</p> : null}
            {p.rewardsAffected.cancelled.length ? <p className="mt-1 text-sm">{t('void.rewardsReplaced', { n: p.rewardsAffected.cancelled.length })}</p> : null}
            {p.droppedAdjustments.length ? <p className="mt-1 text-sm">{t('void.dropped', { n: p.droppedAdjustments.length })}</p> : null}
          </Alert>
          {!p.allowed ? <Alert tone="danger">{t('void.notAllowed')}</Alert> : null}
          {p.requiresAcknowledgement ? <Checkbox label={t('void.acknowledge')} checked={ack} onChange={(e) => setAck(e.target.checked)} /> : null}
          <Field id="void-reason" label={t('customers.reason')} hint={t('customers.reasonHint')}>
            <Input id="void-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {doVoid.isError ? <Alert tone="danger">{errorMessage(t, doVoid.error)}</Alert> : null}
          <div className="flex gap-3">
            <Button type="submit" variant="danger" disabled={!p.allowed || reason.trim().length < 3 || (p.requiresAcknowledgement && !ack) || doVoid.isPending}>
              {t('void.submit')}
            </Button>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : null}
    </Dialog>
  );
}

export function PartialRefundDialog({ visit, onClose, onVoidInstead }: { visit: Pick<Visit, 'id' | 'eligibleAmountMinor' | 'currency'>; onClose: () => void; onVoidInstead: () => void }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const key = useRef(newIdempotencyKey());
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const minor = inputToMillimes(amount);
  const refund = useMutation({
    mutationFn: () =>
      api<{ pointsRemoved: number; refundedTotalMinor: number; progress: { earnedPoints: number; requiredPoints: number } | null }>(`/t/${d.tenant.slug}/visits/${visit.id}/partial-refund?locale=${i18n.language}`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key.current },
        body: { refundAmountMinor: minor, reason: reason.trim() },
      }),
    onSuccess: () => invalidate(),
  });
  if (refund.isSuccess) {
    return (
      <Dialog title={t('refund.title')} onClose={onClose}>
        <p role="status">{t('refund.done', { points: refund.data.pointsRemoved })}</p>
        {refund.data.progress ? <p>{t('void.progressAfter', { earned: refund.data.progress.earnedPoints, required: refund.data.progress.requiredPoints })}</p> : null}
        <Button onClick={onClose}>{t('common.close')}</Button>
      </Dialog>
    );
  }
  const err = refund.error;
  return (
    <Dialog title={t('refund.title')} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          refund.mutate();
        }}
      >
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('refund.eligible', { amount: millimesToInput(visit.eligibleAmountMinor), currency: visit.currency ?? d.tenant.currency })}</p>
        <Field id="rf-amount" label={t('refund.amount', { currency: visit.currency ?? d.tenant.currency })} error={minor === undefined ? t('services.priceInvalid') : undefined}>
          <Input id="rf-amount" inputMode="decimal" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field id="rf-reason" label={t('customers.reason')} hint={t('refund.reasonHint')}>
          <Input id="rf-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {err ? (
          <Alert tone="danger">
            {isApiError(err, 'ADJUSTMENT_EXCEEDS_PROGRESS') ? (
              <>
                {t('refund.exceedsProgress', { available: String(err.body.available) })}{' '}
                <button type="button" className="underline" onClick={onVoidInstead}>
                  {t('refund.voidInstead')}
                </button>
              </>
            ) : isApiError(err, 'REFUND_NOT_APPLICABLE') && err.body.reason === 'no_points_to_remove' ? (
              t('refund.noPoints')
            ) : (
              errorMessage(t, err)
            )}
          </Alert>
        ) : null}
        <div className="flex gap-3">
          <Button type="submit" disabled={!minor || reason.trim().length < 10 || refund.isPending}>
            {t('refund.submit')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function AdjustDialog({ customerId, onClose }: { customerId: string; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const reauth = useReauth();
  const key = useRef(newIdempotencyKey());
  const [kind, setKind] = useState<'goodwill' | 'correction' | 'migration'>('goodwill');
  const [direction, setDirection] = useState<'add' | 'remove'>('add');
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const n = /^\d+$/.test(points) ? Number(points) : 0;
  const signed = kind === 'correction' && direction === 'remove' ? -n : n;
  const adjust = useMutation({
    mutationFn: () =>
      reauth.run(() =>
        api(`/t/${d.tenant.slug}/customers/${customerId}/loyalty-adjustments?locale=${i18n.language}`, {
          method: 'POST',
          headers: { 'Idempotency-Key': key.current },
          body: { points: signed, kind, reason: reason.trim() },
        }),
      ),
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  });
  return (
    <Dialog title={t('adjust.title')} onClose={onClose}>
      {reauth.dialog}
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          adjust.mutate();
        }}
      >
        <Field id="adj-kind" label={t('adjust.kind')}>
          <Select id="adj-kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            {(['goodwill', 'correction', 'migration'] as const).map((k) => (
              <option key={k} value={k}>
                {t(`loyalty.ledger.kinds.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        {kind === 'correction' ? (
          <Field id="adj-dir" label={t('adjust.direction')}>
            <Select id="adj-dir" value={direction} onChange={(e) => setDirection(e.target.value as typeof direction)}>
              <option value="add">{t('adjust.add')}</option>
              <option value="remove">{t('adjust.remove')}</option>
            </Select>
          </Field>
        ) : null}
        <Field id="adj-points" label={t('adjust.points')}>
          <Input id="adj-points" inputMode="numeric" dir="ltr" value={points} onChange={(e) => setPoints(e.target.value)} />
        </Field>
        <Field id="adj-reason" label={t('customers.reason')} hint={t('refund.reasonHint')}>
          <Input id="adj-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {adjust.isError && !isCancelled(adjust.error) ? (
          <Alert tone="danger">
            {isApiError(adjust.error, 'ADJUSTMENT_EXCEEDS_PROGRESS')
              ? t('refund.exceedsProgress', { available: String(adjust.error.body.available) })
              : isApiError(adjust.error, 'ADJUSTMENT_TOO_LARGE')
                ? t('adjust.tooLarge', { max: String(adjust.error.body.max) })
                : errorMessage(t, adjust.error)}
          </Alert>
        ) : null}
        <div className="flex gap-3">
          <Button type="submit" disabled={n < 1 || reason.trim().length < 10 || adjust.isPending}>
            {t('adjust.submit')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
