import { Alert, Badge, Button, Checkbox, Dialog, Field, Input, ProgressDisplay, Select, Skeleton } from '@lp/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, isApiError, newIdempotencyKey } from '../../lib/api.js';
import { useCurrentBranch } from '../../lib/branch.js';
import { errorMessage } from '../../lib/forms.js';
import { inputToMillimes, millimesToInput } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can, useInvalidateTenant, useProgram, useRoster, useServices } from '../../lib/queries.js';
import type { AvailableReward, CustomerDetails, RecordedVisit, VisitQuote } from '../../lib/types.js';
import { progressLabel } from '../customers/LoyaltyTabs.js';
import { RedeemDialog } from './RedeemDialog.js';

/**
 * B-08 Visit confirmation (adaptive). The Idempotency-Key is created when the sheet opens and reused
 * for every retry. Points, suggestions, caps and cooldowns all come from POST /visits/quote; the
 * sheet only collects the visit facts (§11.16 #8).
 */
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setV(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return v;
}

const time = (iso: string, locale: string) => new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

function Success({ result, unit, onRedeem, onClose }: { result: RecordedVisit; unit: string; onRedeem: (r: AvailableReward) => void; onClose: () => void }) {
  const { t } = useTranslation();
  // §22 B-08: back to the scanner after 4 seconds — unless a reward was just unlocked.
  useEffect(() => {
    if (result.rewardsIssued.length) return;
    const timer = setTimeout(onClose, 4000);
    return () => clearTimeout(timer);
  }, [result, onClose]);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-2xl font-semibold" role="status">
        {result.pointsEarned > 0 ? t('visit.earned', { points: result.pointsEarned, unit }) : t('visit.recordedNoPoints')}
      </p>
      {result.progress ? <ProgressDisplay earned={result.progress.earnedPoints} required={result.progress.requiredPoints} label={progressLabel(t, result.progress)} /> : null}
      {result.reviewStatus === 'pending' ? <Alert tone="info">{t('visit.flagged')}</Alert> : null}
      {result.rewardsIssued.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success-600 bg-success-600/10 p-3">
          <span>🎉 {t('visit.unlocked', { reward: r.text })}</span>
          <Button onClick={() => onRedeem(r)}>{t('visit.redeemNow')}</Button>
        </div>
      ))}
      <Button variant="secondary" onClick={onClose}>
        {result.rewardsIssued.length ? t('visit.later') : t('common.close')}
      </Button>
    </div>
  );
}

export function VisitSheet({ customerId, source, onClose }: { customerId: string; source: 'qr_scan' | 'manual_search'; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const slug = d.tenant.slug;
  const invalidate = useInvalidateTenant(slug);
  const branch = useCurrentBranch();
  const services = useServices(slug);
  const roster = useRoster(slug);
  const program = useProgram(slug);
  const key = useRef(newIdempotencyKey());
  const customer = useQuery({ queryKey: ['t', slug, 'customer', customerId, i18n.language], queryFn: () => api<CustomerDetails>(`/t/${slug}/customers/${customerId}?locale=${i18n.language}`) });

  const [lines, setLines] = useState<Record<string, number> | null>(null);
  const [performer, setPerformer] = useState('');
  const [amount, setAmount] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [override, setOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [redeeming, setRedeeming] = useState<AvailableReward | null>(null);

  const active = useMemo(() => services.data?.items.filter((s) => s.status === 'active') ?? [], [services.data]);
  // Defaults: the business's default services, else the customer's last services (B-08).
  useEffect(() => {
    if (lines !== null || !customer.data || !services.data) return;
    const defaults = d.settings.visitForm.defaultServiceIds.filter((id) => active.some((s) => s.id === id));
    const last = customer.data.lastServiceIds.filter((id) => active.some((s) => s.id === id));
    const start = defaults.length ? defaults : last.length ? last : active.length === 1 ? [active[0]!.id] : [];
    setLines(Object.fromEntries(start.map((id) => [id, 1])));
  }, [customer.data, services.data, active, d.settings.visitForm.defaultServiceIds, lines]);

  const version = program.data?.version ?? null;
  const perAmount = version?.earningModel === 'per_amount';
  const perService = version?.earningModel === 'per_service';
  const eligible = (id: string) => !version || version.allServicesEligible || version.eligibleServices.some((e) => e.serviceId === id);
  const chosen = Object.entries(lines ?? {}).filter(([, q]) => q > 0);
  const amountMinor = amount === null ? undefined : inputToMillimes(amount);
  const staffRole = d.membership.role === 'staff';

  const body = (extra: Record<string, unknown> = {}) => ({
    customerId,
    branchId: branch.branchId,
    source,
    lines: chosen.map(([serviceId, quantity]) => ({ serviceId, quantity })),
    ...(perAmount && amountMinor !== undefined && amountMinor !== null ? { eligibleAmountMinor: amountMinor } : {}),
    ...(performer ? { performedByStaffMemberId: performer } : {}),
    ...extra,
  });
  const quoteKey = useDebounced(JSON.stringify(body()), 300);
  const quote = useQuery({
    queryKey: ['t', slug, 'visit-quote', quoteKey],
    queryFn: () => api<VisitQuote>(`/t/${slug}/visits/quote`, { method: 'POST', body: JSON.parse(quoteKey) }),
    enabled: chosen.length > 0 && !!branch.branchId,
    retry: false,
  });
  // Pre-fill the server suggestion until staff type their own amount.
  useEffect(() => {
    if (perAmount && amount === null && quote.data && quote.data.suggestedEligibleAmountMinor !== null) setAmount(millimesToInput(quote.data.suggestedEligibleAmountMinor));
  }, [perAmount, amount, quote.data]);

  const suggested = quote.data?.suggestedEligibleAmountMinor ?? null;
  const changed = perAmount && suggested !== null && amountMinor !== undefined && amountMinor !== null && amountMinor !== suggested;
  const increased = changed && (amountMinor as number) > suggested;
  const blockedIncrease = increased && !can(d, 'visits:amount_override');
  const cooldownActive = !!quote.data?.cooldownUntil && new Date(quote.data.cooldownUntil) > new Date();
  const unit = version?.unitLabelPlural ?? '';

  const record = useMutation({
    mutationFn: () =>
      api<RecordedVisit>(`/t/${slug}/visits?locale=${i18n.language}`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key.current },
        body: body({
          ...(changed && reason.trim() ? { amountOverrideReason: reason.trim() } : {}),
          ...(cooldownActive && override ? { cooldownOverride: { reason: overrideReason.trim() } } : {}),
        }),
      }),
    onSuccess: () => invalidate(),
  });

  const c = customer.data;
  const title = c ? [c.customer.firstName, c.customer.lastName].filter(Boolean).join(' ') : t('common.loading');
  if (redeeming) return <RedeemDialog reward={redeeming} customerName={title} onClose={() => setRedeeming(null)} />;
  if (record.isSuccess) {
    return (
      <Dialog title={title} onClose={onClose}>
        <Success result={record.data} unit={unit} onRedeem={setRedeeming} onClose={onClose} />
      </Dialog>
    );
  }

  const needsReason = changed && reason.trim().length < 5;
  const needsAmount = perAmount && (amountMinor === undefined || amountMinor === null);
  const needsPerformer = d.settings.visitForm.requirePerformer && !performer;
  const cooldownBlocks = cooldownActive && (staffRole || !override || overrideReason.trim().length < 3);
  // needsAmount covers an empty or invalid amount on per-amount programs; other models have no amount
  // field, so `amountMinor` stays undefined there (P13: this used to disable the button for them).
  const disabled = record.isPending || !branch.branchId || chosen.length === 0 || needsAmount || needsReason || blockedIncrease || needsPerformer || cooldownBlocks;
  const err = record.error;
  const activeRoster = roster.data?.items.filter((s) => s.status === 'active') ?? [];

  return (
    <Dialog title={title} onClose={onClose}>
      {!c ? (
        <Skeleton className="h-40" />
      ) : (
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!disabled) record.mutate();
          }}
        >
          <p className="-mt-2 font-mono text-sm text-neutral-500">{c.customer.memberCode}</p>
          {c.customer.status !== 'active' ? <Alert tone="danger">{t('errors.CUSTOMER_INACTIVE')}</Alert> : null}
          {c.progress ? <ProgressDisplay earned={c.progress.earnedPoints} required={c.progress.requiredPoints} label={progressLabel(t, c.progress)} /> : null}
          {c.availableRewards.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-success-600/10 px-3 py-2">
              <span>🎁 {r.text}</span>
              {can(d, 'rewards:redeem') ? (
                <Button variant="secondary" onClick={() => setRedeeming(r)}>
                  {t('visit.redeem')}
                </Button>
              ) : null}
            </div>
          ))}

          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-medium">{t('visit.services')}</legend>
            {active.map((s) => {
              const q = lines?.[s.id] ?? 0;
              return (
                <div key={s.id} className="flex min-h-12 items-center justify-between gap-2">
                  <Checkbox label={s.name} checked={q > 0} onChange={(e) => setLines({ ...lines, [s.id]: e.target.checked ? 1 : 0 })} />
                  <span className="flex items-center gap-2">
                    {!eligible(s.id) ? <Badge>{t('visit.noPoints')}</Badge> : null}
                    {perService && q > 0 ? (
                      <span className="flex items-center gap-1" dir="ltr">
                        <button type="button" aria-label={t('visit.less', { name: s.name })} className="size-10 rounded-lg ring-1 ring-current/20" onClick={() => setLines({ ...lines, [s.id]: Math.max(0, q - 1) })}>
                          −
                        </button>
                        <span className="w-6 text-center">{q}</span>
                        <button type="button" aria-label={t('visit.more', { name: s.name })} className="size-10 rounded-lg ring-1 ring-current/20" onClick={() => setLines({ ...lines, [s.id]: Math.min(99, q + 1) })}>
                          +
                        </button>
                      </span>
                    ) : null}
                  </span>
                </div>
              );
            })}
          </fieldset>

          {activeRoster.length ? (
            <Field id="v-performer" label={t('visit.performer')}>
              <Select id="v-performer" value={performer} onChange={(e) => setPerformer(e.target.value)}>
                <option value="">{d.settings.visitForm.requirePerformer ? '—' : t('visit.performerNone')}</option>
                {activeRoster.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.displayName}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}

          {perAmount ? (
            <div className="flex flex-col gap-2">
              <Field
                id="v-amount"
                label={t('visit.amount', { currency: d.tenant.currency })}
                hint={suggested !== null ? t('visit.suggested', { amount: millimesToInput(suggested) }) : t('visit.enterAmount')}
                error={amountMinor === undefined ? t('services.priceInvalid') : isApiError(err, 'AMOUNT_EXCEEDS_TOTAL') ? t('errors.AMOUNT_EXCEEDS_TOTAL') : undefined}
              >
                <Input id="v-amount" inputMode="decimal" dir="ltr" autoFocus={isApiError(err, 'AMOUNT_REQUIRED')} value={amount ?? ''} onChange={(e) => setAmount(e.target.value)} />
              </Field>
              {changed ? (
                <Field id="v-reason" label={t('visit.reason')} hint={t('visit.reasonHint')}>
                  <Input id="v-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
                </Field>
              ) : null}
              {blockedIncrease ? <Alert tone="warning">{t('visit.askManager')}</Alert> : null}
              <p className="text-sm text-neutral-500">{t('visit.declaredNotice')}</p>
            </div>
          ) : null}

          {cooldownActive && quote.data?.cooldownUntil ? (
            <Alert tone="warning">
              {t('visit.cooldown', { time: time(quote.data.cooldownUntil, i18n.language) })}
              {!staffRole ? (
                <div className="mt-2 flex flex-col gap-2">
                  <Checkbox label={t('visit.override')} checked={override} onChange={(e) => setOverride(e.target.checked)} />
                  {override ? (
                    <Field id="v-ovr" label={t('visit.reason')}>
                      <Input id="v-ovr" maxLength={500} value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} />
                    </Field>
                  ) : null}
                </div>
              ) : null}
            </Alert>
          ) : null}

          <p className="font-medium" role="status" aria-live="polite">
            {quote.isFetching && !quote.data ? '…' : null}
            {quote.data
              ? quote.data.programStatus === 'paused'
                ? t('visit.paused')
                : quote.data.completesRewards > 0
                  ? t('visit.thisVisitUnlocks', { points: quote.data.points, unit, n: quote.data.completesRewards, reward: c.progress?.rewardText ?? '' })
                  : t('visit.thisVisit', { points: quote.data.points, unit, after: (c.progress?.earnedPoints ?? 0) + quote.data.points, required: c.progress?.requiredPoints ?? '' })
              : null}
            {quote.data?.capped ? <span className="block text-sm text-neutral-500">{t('visit.capped')}</span> : null}
          </p>
          {quote.isError && !isApiError(quote.error, 'AMOUNT_EXCEEDS_TOTAL') ? <Alert tone="danger">{errorMessage(t, quote.error)}</Alert> : null}
          {err && !isApiError(err, 'AMOUNT_EXCEEDS_TOTAL') ? (
            <Alert tone="danger">{isApiError(err, 'LOYALTY_COOLDOWN_ACTIVE') ? t('visit.cooldown', { time: time(String(err.body.until), i18n.language) }) : errorMessage(t, err)}</Alert>
          ) : null}
          {!branch.branchId && !branch.loading ? <Alert tone="danger">{t('errors.BRANCH_NOT_ALLOWED')}</Alert> : null}
          <Button type="submit" disabled={disabled} className="min-h-14 text-lg">
            {t('visit.confirm')}
          </Button>
        </form>
      )}
    </Dialog>
  );
}
