import { Alert, Button, Card, Checkbox, Dialog, Field, Input, Select } from '@lp/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, isApiError } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { inputToMillimes, millimesToInput } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { useInvalidateTenant } from '../../lib/queries.js';
import type { EarningModel, ProgramPreview, ProgramRules, ProgramVersion, RewardType, Service } from '../../lib/types.js';

/**
 * `ProgramRulesForm` (B-12): the form adapts to the earning model and shows only that model's fields
 * (§9.7 exclusive field sets). Every value is a string while typing; `toRules` builds the
 * ProgramRulesInput the API validates again. Points and outcomes always come from the server preview.
 */
const MODELS: EarningModel[] = ['per_visit', 'per_service', 'per_amount'];
const REWARD_TYPES: RewardType[] = ['free_service', 'discount_percent', 'discount_amount', 'custom'];
const COOLDOWNS = [0, 60, 120, 240, 720, 1440, 10080];

interface Draft {
  earningModel: EarningModel;
  pointsPerVisit: string;
  amountUnit: string;
  pointsPerAmountUnit: string;
  maxPointsPerVisit: string;
  reviewThreshold: string;
  requiredPoints: string;
  unitLabelSingular: string;
  unitLabelPlural: string;
  allServicesEligible: boolean;
  eligible: Record<string, { on: boolean; points: string }>;
  rewardType: RewardType;
  rewardServiceId: string;
  rewardPercent: string;
  rewardAmount: string;
  rewardName: string;
  rewardDescription: string;
  validityDays: string;
  cooldown: number;
  sourceTemplateId: string | null;
}

const str = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));

export function toDraft(r: ProgramRules | null, services: Service[], defaults: { singular: string; plural: string }): Draft {
  const eligible: Draft['eligible'] = {};
  for (const s of services) {
    const e = r?.eligibleServices.find((x) => x.serviceId === s.id);
    eligible[s.id] = { on: !!e, points: str(e?.points ?? 1) };
  }
  const reward = r?.reward;
  return {
    earningModel: r?.earningModel ?? 'per_visit',
    pointsPerVisit: str(r?.pointsPerVisit ?? 1),
    amountUnit: millimesToInput(r?.amountUnitMinor ?? 1000),
    pointsPerAmountUnit: str(r?.pointsPerAmountUnit ?? 1),
    maxPointsPerVisit: str(r?.maxPointsPerVisit),
    reviewThreshold: millimesToInput(r?.amountReviewThresholdMinor),
    requiredPoints: str(r?.requiredPoints ?? 10),
    unitLabelSingular: r?.unitLabelSingular ?? defaults.singular,
    unitLabelPlural: r?.unitLabelPlural ?? defaults.plural,
    allServicesEligible: r?.allServicesEligible ?? true,
    eligible,
    rewardType: reward?.type ?? 'custom',
    rewardServiceId: reward?.type === 'free_service' ? (reward.serviceId ?? '') : '',
    rewardPercent: reward?.type === 'discount_percent' ? String(reward.percent) : '',
    rewardAmount: reward?.type === 'discount_amount' ? millimesToInput(reward.amountMinor) : '',
    rewardName: reward?.name ?? '',
    rewardDescription: reward?.description ?? '',
    validityDays: str(r ? r.rewardValidityDays : 90),
    cooldown: r?.minMinutesBetweenVisits ?? 0,
    sourceTemplateId: r?.sourceTemplateId ?? null,
  };
}

const int = (s: string, min: number, max: number) => (/^\d+$/.test(s.trim()) && Number(s) >= min && Number(s) <= max ? Number(s) : null);

/** Draft → ProgramRulesInput, or the fields to fix (keys are form field names). */
export function toRules(d: Draft): { rules: Record<string, unknown> | null; errors: Record<string, string> } {
  const e: Record<string, string> = {};
  const required = int(d.requiredPoints, 1, 10_000);
  if (required === null) e.requiredPoints = 'range';
  const label = (s: string) => s.trim().length >= 1 && s.trim().length <= 30;
  if (!label(d.unitLabelSingular)) e.unitLabelSingular = 'required';
  if (!label(d.unitLabelPlural)) e.unitLabelPlural = 'required';
  const rules: Record<string, unknown> = { earningModel: d.earningModel };
  if (d.earningModel === 'per_visit') {
    const p = int(d.pointsPerVisit, 1, 1000);
    if (p === null) e.pointsPerVisit = 'range';
    rules.pointsPerVisit = p;
  }
  if (d.earningModel !== 'per_visit' && d.maxPointsPerVisit.trim() !== '') {
    const cap = int(d.maxPointsPerVisit, 1, 100_000);
    if (cap === null || (required !== null && cap > required * 10)) e.maxPointsPerVisit = 'cap';
    rules.maxPointsPerVisit = cap;
  }
  if (d.earningModel === 'per_amount') {
    const unit = inputToMillimes(d.amountUnit);
    if (!unit) e.amountUnit = 'amount';
    rules.amountUnitMinor = unit;
    const ppu = int(d.pointsPerAmountUnit, 1, 1000);
    if (ppu === null) e.pointsPerAmountUnit = 'range';
    rules.pointsPerAmountUnit = ppu;
    if (d.maxPointsPerVisit.trim() === '') e.maxPointsPerVisit = 'required';
    if (d.reviewThreshold.trim() !== '') {
      const th = inputToMillimes(d.reviewThreshold);
      if (!th) e.reviewThreshold = 'amount';
      rules.amountReviewThresholdMinor = th;
    }
  }
  const all = d.earningModel === 'per_service' ? false : d.allServicesEligible;
  const chosen = Object.entries(d.eligible).filter(([, v]) => v.on);
  const eligibleServices = all
    ? []
    : chosen.map(([serviceId, v]) => {
        if (d.earningModel !== 'per_service') return { serviceId };
        const pts = int(v.points, 1, 1000);
        if (pts === null) e[`points.${serviceId}`] = 'range';
        return { serviceId, points: pts };
      });
  if (!all && chosen.length === 0) e.eligible = 'required';
  const name = d.rewardName.trim();
  if (!name) e.rewardName = 'required';
  const description = d.rewardDescription.trim() ? { description: d.rewardDescription.trim() } : {};
  let reward: Record<string, unknown> = { type: d.rewardType, name, ...description };
  if (d.rewardType === 'free_service') {
    if (!d.rewardServiceId) e.rewardServiceId = 'required';
    reward = { ...reward, serviceId: d.rewardServiceId };
  }
  if (d.rewardType === 'discount_percent') {
    const pct = Number(d.rewardPercent.replace(',', '.'));
    if (!/^\d{1,3}([.,]\d{1,2})?$/.test(d.rewardPercent.trim()) || pct < 0.01 || pct > 100) e.rewardPercent = 'percent';
    reward = { ...reward, percent: pct };
  }
  if (d.rewardType === 'discount_amount') {
    const amt = inputToMillimes(d.rewardAmount);
    if (!amt) e.rewardAmount = 'amount';
    reward = { ...reward, amountMinor: amt };
  }
  const validity = d.validityDays.trim() === '' ? null : int(d.validityDays, 1, 730);
  if (d.validityDays.trim() !== '' && validity === null) e.validityDays = 'range';
  Object.assign(rules, {
    requiredPoints: required,
    unitLabelSingular: d.unitLabelSingular.trim(),
    unitLabelPlural: d.unitLabelPlural.trim(),
    allServicesEligible: all,
    eligibleServices,
    reward,
    rewardValidityDays: validity,
    minMinutesBetweenVisits: d.cooldown,
    ...(d.sourceTemplateId ? { sourceTemplateId: d.sourceTemplateId } : {}),
  });
  return { rules: Object.keys(e).length ? null : rules, errors: e };
}

function useDebounced<T>(value: T, ms = 400): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setV(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return v;
}

function PreviewPanel({ rules }: { rules: Record<string, unknown> | null }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const debounced = useDebounced(rules ? JSON.stringify(rules) : null);
  const preview = useQuery({
    queryKey: ['t', d.tenant.slug, 'loyalty-preview', debounced, i18n.language],
    queryFn: () => api<ProgramPreview>(`/t/${d.tenant.slug}/loyalty/program/preview?locale=${i18n.language}`, { method: 'POST', body: { rules: JSON.parse(debounced!) } }),
    enabled: debounced !== null,
    retry: false,
  });
  const singular = (rules?.unitLabelSingular as string) ?? '';
  const plural = (rules?.unitLabelPlural as string) ?? '';
  return (
    <Card className="flex flex-col gap-2 lg:sticky lg:top-4">
      <h2 className="font-semibold">{t('loyalty.preview.title')}</h2>
      {!rules ? <p className="text-sm text-neutral-500">{t('loyalty.preview.incomplete')}</p> : null}
      {preview.isError ? <Alert tone="danger">{errorMessage(t, preview.error)}</Alert> : null}
      {preview.data ? (
        <>
          <p>{t('loyalty.preview.sample', { points: preview.data.pointsForSample, unit: preview.data.pointsForSample === 1 ? singular : plural })}</p>
          {preview.data.visitsToReward ? <p>{t('loyalty.preview.visits', { count: preview.data.visitsToReward })}</p> : null}
          <div className="rounded-xl bg-brand-600 p-4 text-white">
            <p className="text-sm opacity-80">{d.tenant.name}</p>
            <p className="mt-2 text-lg font-semibold">{t('loyalty.preview.card', { required: rules?.requiredPoints as number, unit: plural, reward: preview.data.rewardText })}</p>
          </div>
          {!preview.data.earningModelAvailable ? <Alert tone="warning">{t('errors.EARNING_MODEL_NOT_IN_PLAN')}</Alert> : null}
        </>
      ) : null}
    </Card>
  );
}

export function RulesForm({
  initial,
  services,
  allowedModels,
  hasVersion,
  onSaved,
  onCancel,
  submitLabel,
}: {
  initial: ProgramRules | null;
  services: Service[];
  allowedModels: string[];
  hasVersion: boolean;
  onSaved: (r: { version: ProgramVersion; activeCyclesKeepPreviousRules: number }) => void;
  onCancel?: () => void;
  submitLabel: string;
}) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial, services, { singular: d.category.unitLabel.singular, plural: d.category.unitLabel.plural }));
  const [touched, setTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((x) => ({ ...x, [k]: v }));
  const { rules, errors } = useMemo(() => toRules(draft), [draft]);
  const save = useMutation({
    mutationFn: () => api<{ version: ProgramVersion; activeCyclesKeepPreviousRules: number }>(`/t/${d.tenant.slug}/loyalty/program?locale=${i18n.language}`, { method: 'PUT', body: rules }),
    onSuccess: async (r) => {
      setConfirming(false);
      await invalidate();
      onSaved(r);
    },
    onError: () => setConfirming(false),
  });
  const err = (k: string) => (touched && errors[k] ? t(`loyalty.errors.${errors[k]}`) : undefined);
  const submit = () => {
    setTouched(true);
    if (!rules) return;
    if (hasVersion) setConfirming(true);
    else save.mutate();
  };
  const money = d.tenant.currency;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <form
        className="flex flex-col gap-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {save.isError ? (
          <Alert tone="danger">
            {isApiError(save.error, 'VALIDATION_FAILED') ? t('errors.VALIDATION_FAILED') : errorMessage(t, save.error)}
          </Alert>
        ) : null}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-semibold">{t('loyalty.model.title')}</legend>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup">
            {MODELS.map((m) => {
              const locked = !allowedModels.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={draft.earningModel === m}
                  disabled={locked}
                  onClick={() => set('earningModel', m)}
                  className={`flex min-h-20 flex-col items-start gap-1 rounded-lg border p-3 text-start disabled:opacity-50 ${draft.earningModel === m ? 'border-brand-600 ring-2 ring-brand-600' : 'border-neutral-200 dark:border-neutral-700'}`}
                >
                  <span className="font-medium">{t(`loyalty.model.${m}`)}</span>
                  <span className="text-sm text-neutral-500">{locked ? t('loyalty.model.locked') : t(`loyalty.model.${m}_hint`)}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          {draft.earningModel === 'per_visit' ? (
            <Field id="r-ppv" label={t('loyalty.fields.pointsPerVisit')} error={err('pointsPerVisit')}>
              <Input id="r-ppv" inputMode="numeric" dir="ltr" value={draft.pointsPerVisit} onChange={(e) => set('pointsPerVisit', e.target.value)} />
            </Field>
          ) : null}
          {draft.earningModel === 'per_amount' ? (
            <>
              <Field id="r-unit" label={t('loyalty.fields.amountUnit', { currency: money })} hint="1.000" error={err('amountUnit')}>
                <Input id="r-unit" inputMode="decimal" dir="ltr" value={draft.amountUnit} onChange={(e) => set('amountUnit', e.target.value)} />
              </Field>
              <Field id="r-ppu" label={t('loyalty.fields.pointsPerAmountUnit')} error={err('pointsPerAmountUnit')}>
                <Input id="r-ppu" inputMode="numeric" dir="ltr" value={draft.pointsPerAmountUnit} onChange={(e) => set('pointsPerAmountUnit', e.target.value)} />
              </Field>
              <Field id="r-threshold" label={t('loyalty.fields.reviewThreshold', { currency: money })} hint={t('loyalty.fields.reviewThresholdHint')} error={err('reviewThreshold')}>
                <Input id="r-threshold" inputMode="decimal" dir="ltr" value={draft.reviewThreshold} onChange={(e) => set('reviewThreshold', e.target.value)} />
              </Field>
            </>
          ) : null}
          {draft.earningModel !== 'per_visit' ? (
            <Field id="r-cap" label={t(draft.earningModel === 'per_amount' ? 'loyalty.fields.capRequired' : 'loyalty.fields.cap')} error={err('maxPointsPerVisit')}>
              <Input id="r-cap" inputMode="numeric" dir="ltr" value={draft.maxPointsPerVisit} onChange={(e) => set('maxPointsPerVisit', e.target.value)} />
            </Field>
          ) : null}
          <Field id="r-required" label={t('loyalty.fields.requiredPoints')} error={err('requiredPoints')}>
            <Input id="r-required" inputMode="numeric" dir="ltr" value={draft.requiredPoints} onChange={(e) => set('requiredPoints', e.target.value)} />
          </Field>
          <Field id="r-singular" label={t('loyalty.fields.unitSingular')} error={err('unitLabelSingular')}>
            <Input id="r-singular" maxLength={30} value={draft.unitLabelSingular} onChange={(e) => set('unitLabelSingular', e.target.value)} />
          </Field>
          <Field id="r-plural" label={t('loyalty.fields.unitPlural')} error={err('unitLabelPlural')}>
            <Input id="r-plural" maxLength={30} value={draft.unitLabelPlural} onChange={(e) => set('unitLabelPlural', e.target.value)} />
          </Field>
        </div>
        <Alert tone="info">{t('loyalty.thresholdExplained')}</Alert>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-semibold">{t('loyalty.eligible.title')}</legend>
          {draft.earningModel !== 'per_service' ? (
            <Checkbox label={t('loyalty.eligible.all')} checked={draft.allServicesEligible} onChange={(e) => set('allServicesEligible', e.target.checked)} />
          ) : (
            <p className="text-sm text-neutral-500">{t('loyalty.eligible.perService')}</p>
          )}
          {draft.earningModel === 'per_service' || !draft.allServicesEligible ? (
            <ul className="flex flex-col gap-1">
              {services.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-3">
                  <Checkbox label={s.name} checked={draft.eligible[s.id]?.on ?? false} onChange={(e) => set('eligible', { ...draft.eligible, [s.id]: { ...draft.eligible[s.id]!, on: e.target.checked } })} />
                  {draft.earningModel === 'per_service' && draft.eligible[s.id]?.on ? (
                    <Input
                      aria-label={t('loyalty.eligible.points', { name: s.name })}
                      className="w-24"
                      inputMode="numeric"
                      dir="ltr"
                      invalid={!!err(`points.${s.id}`)}
                      value={draft.eligible[s.id]!.points}
                      onChange={(e) => set('eligible', { ...draft.eligible, [s.id]: { ...draft.eligible[s.id]!, points: e.target.value } })}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {err('eligible') ? <p className="text-sm text-danger-600">{t('errors.NO_ELIGIBLE_SERVICES')}</p> : null}
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 font-semibold">{t('loyalty.reward.title')}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="r-rtype" label={t('loyalty.reward.type')}>
              <Select id="r-rtype" value={draft.rewardType} onChange={(e) => set('rewardType', e.target.value as RewardType)}>
                {REWARD_TYPES.map((r) => (
                  <option key={r} value={r}>
                    {t(`loyalty.reward.types.${r}`)}
                  </option>
                ))}
              </Select>
            </Field>
            {draft.rewardType === 'free_service' ? (
              <Field id="r-rservice" label={t('loyalty.reward.service')} error={err('rewardServiceId')}>
                <Select id="r-rservice" value={draft.rewardServiceId} onChange={(e) => set('rewardServiceId', e.target.value)}>
                  <option value="">—</option>
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            {draft.rewardType === 'discount_percent' ? (
              <Field id="r-percent" label={t('loyalty.reward.percent')} error={err('rewardPercent')}>
                <Input id="r-percent" inputMode="decimal" dir="ltr" value={draft.rewardPercent} onChange={(e) => set('rewardPercent', e.target.value)} />
              </Field>
            ) : null}
            {draft.rewardType === 'discount_amount' ? (
              <Field id="r-amount" label={t('loyalty.reward.amount', { currency: money })} error={err('rewardAmount')}>
                <Input id="r-amount" inputMode="decimal" dir="ltr" value={draft.rewardAmount} onChange={(e) => set('rewardAmount', e.target.value)} />
              </Field>
            ) : null}
            <Field id="r-rname" label={t('loyalty.reward.name')} error={err('rewardName')}>
              <Input id="r-rname" maxLength={80} value={draft.rewardName} onChange={(e) => set('rewardName', e.target.value)} />
            </Field>
            <Field id="r-rdesc" label={t('loyalty.reward.description')}>
              <Input id="r-rdesc" maxLength={500} value={draft.rewardDescription} onChange={(e) => set('rewardDescription', e.target.value)} />
            </Field>
            <Field id="r-validity" label={t('loyalty.fields.validity')} hint={t('loyalty.fields.validityHint')} error={err('validityDays')}>
              <Input id="r-validity" inputMode="numeric" dir="ltr" value={draft.validityDays} onChange={(e) => set('validityDays', e.target.value)} />
            </Field>
            <Field id="r-cooldown" label={t('loyalty.fields.cooldown')}>
              <Select id="r-cooldown" value={String(draft.cooldown)} onChange={(e) => set('cooldown', Number(e.target.value))}>
                {(COOLDOWNS.includes(draft.cooldown) ? COOLDOWNS : [...COOLDOWNS, draft.cooldown].sort((a, b) => a - b)).map((m) => (
                  <option key={m} value={m}>
                    {m === 0 ? t('loyalty.cooldown.none') : m % 1440 === 0 ? t('loyalty.cooldown.days', { count: m / 1440 }) : m % 60 === 0 ? t('loyalty.cooldown.hours', { count: m / 60 }) : t('loyalty.cooldown.minutes', { count: m })}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </fieldset>

        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={save.isPending}>
            {submitLabel}
          </Button>
          {onCancel ? (
            <Button variant="secondary" onClick={onCancel}>
              {t('common.cancel')}
            </Button>
          ) : null}
        </div>
        {confirming ? (
          <Dialog title={t('loyalty.save.title')} onClose={() => setConfirming(false)}>
            <p>{t('loyalty.save.body')}</p>
            <div className="flex gap-3">
              <Button disabled={save.isPending} onClick={() => save.mutate()}>
                {t('common.confirm')}
              </Button>
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                {t('common.cancel')}
              </Button>
            </div>
          </Dialog>
        ) : null}
      </form>
      <PreviewPanel rules={rules} />
    </div>
  );
}
