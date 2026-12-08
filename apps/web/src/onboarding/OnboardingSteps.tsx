import { Alert, Button, Card, Checkbox, Field, Input, Select, Spinner } from '@lp/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate } from 'react-router';
import { AttributeFields, setValues, toInputs, toPayload, type AttributeInputs } from '../features/services/AttributeFields.js';
import { InviteForm, RosterForm } from '../features/team/Team.js';
import { api, isApiError } from '../lib/api.js';
import { errorMessage } from '../lib/forms.js';
import { checkPriceAndDuration, millimesToInput, needsPrice } from '../lib/format.js';
import { useTenantDetails } from '../lib/outlet.js';
import { useCategoryTemplates, useInvalidateTenant, useLoyaltyTemplates, useOnboarding, useProgram, useRoster, useServices } from '../lib/queries.js';
import { RulesForm } from '../features/loyalty/RulesForm.js';
import type { AttributeDefinition, PriceType, ProgramRules } from '../lib/types.js';
import { Stepper } from './Stepper.js';
import { AbandonBusiness } from './AbandonBusiness.js';

const PRICE_TYPES: PriceType[] = ['fixed', 'from', 'variable', 'free'];

interface Row {
  key: string;
  templateId: string | null;
  include: boolean;
  name: string;
  priceType: PriceType;
  price: string;
  duration: string;
  attrs: AttributeInputs;
  error?: string | undefined;
}

function RowEditor({ row, defs, onChange }: { row: Row; defs: AttributeDefinition[]; onChange: (patch: Partial<Row>) => void }) {
  const { t } = useTranslation();
  const id = `row-${row.key}`;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_1fr]">
        <Field id={`${id}-name`} label={t('services.name')}>
          <Input id={`${id}-name`} maxLength={80} value={row.name} onChange={(e) => onChange({ name: e.target.value })} />
        </Field>
        <Field id={`${id}-ptype`} label={t('services.priceType')}>
          <Select id={`${id}-ptype`} value={row.priceType} onChange={(e) => onChange({ priceType: e.target.value as PriceType })}>
            {PRICE_TYPES.map((p) => (
              <option key={p} value={p}>
                {t(`services.priceTypes.${p}`)}
              </option>
            ))}
          </Select>
        </Field>
        {needsPrice(row.priceType) ? (
          <Field id={`${id}-price`} label={t('services.price.short')}>
            <Input id={`${id}-price`} inputMode="decimal" dir="ltr" value={row.price} onChange={(e) => onChange({ price: e.target.value })} />
          </Field>
        ) : (
          <span />
        )}
        <Field id={`${id}-duration`} label={t('services.duration')}>
          <Input id={`${id}-duration`} inputMode="numeric" dir="ltr" value={row.duration} onChange={(e) => onChange({ duration: e.target.value })} />
        </Field>
      </div>
      <AttributeFields idPrefix={id} defs={defs} inputs={row.attrs} onChange={(k, v) => onChange({ attrs: { ...row.attrs, [k]: v } })} />
      {row.error ? <p className="text-sm text-danger-600">{row.error}</p> : null}
    </div>
  );
}

/** B-02 step 4: the category's service templates, editable inline, plus "Add your own" (§14.1 step 5). */
export function ServicesStep() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const navigate = useNavigate();
  const status = useOnboarding(d.tenant.slug);
  const templates = useCategoryTemplates(d.category.code);
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const [rows, setRows] = useState<Row[] | null>(null);
  // Attribute fields only when the category's capability is on (the API validates the same way).
  const defs = d.capabilities.includes('service_attributes') ? (templates.data?.serviceAttributes ?? []) : [];

  if (templates.data && rows === null) {
    setRows(
      templates.data.services.map((s) => ({
        key: s.id,
        templateId: s.id,
        include: true,
        name: s.name ?? '',
        priceType: s.priceType,
        price: millimesToInput(s.defaultPrice?.amountMinor),
        duration: s.defaultDurationMinutes?.toString() ?? '',
        attrs: toInputs(defs),
      })),
    );
  }

  // Saving the services starts the free trial on the Trial plan (ADR 0023): no plan step. With no trial
  // left (or if starting it fails), the plan page lets the owner subscribe or retry.
  const save = useMutation({
    mutationFn: async (body: unknown): Promise<'loyalty' | 'plan'> => {
      await api(`/t/${d.tenant.slug}/onboarding/services`, { method: 'POST', body });
      if (status.data?.trialAvailable === false) return 'plan';
      try {
        await api(`/t/${d.tenant.slug}/onboarding/start-trial`, { method: 'POST', body: {} });
        return 'loyalty';
      } catch {
        return 'plan';
      }
    },
    onSuccess: async (next) => {
      await invalidate();
      void navigate(`/t/${d.tenant.slug}/onboarding/${next}`, next === 'loyalty' ? { replace: true } : undefined);
    },
  });

  if (d.tenant.status !== 'pending') return <Navigate to={`/t/${d.tenant.slug}/onboarding/loyalty`} replace />;
  if (templates.isPending || status.isPending || rows === null) return <Spinner label={t('common.loading')} />;
  const alreadyDone = status.data?.checklist.find((c) => c.key === 'services')?.done;
  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs!.map((r) => (r.key === key ? { ...r, ...patch, error: undefined } : r)));

  const submit = () => {
    let failed = false;
    const fromTemplates: unknown[] = [];
    const custom: unknown[] = [];
    const checked = rows.map((r) => {
      if (!r.include) return r;
      const pd = checkPriceAndDuration(r.priceType, r.price, r.duration);
      const attrs = toPayload(defs, r.attrs);
      const error = !r.name.trim()
        ? t('validation.required')
        : pd.errors.price
          ? t('services.priceInvalid')
          : pd.errors.duration
            ? t('services.durationInvalid')
            : attrs.invalid
              ? t('services.attributeInvalid')
              : undefined;
      if (error) {
        failed = true;
        return { ...r, error };
      }
      const item = { name: r.name.trim(), priceType: r.priceType, priceMinor: pd.priceMinor, durationMinutes: pd.durationMinutes, attributes: setValues(attrs.values) };
      if (r.templateId) fromTemplates.push({ templateId: r.templateId, ...item });
      else custom.push(item);
      return r;
    });
    setRows(checked);
    if (!failed && fromTemplates.length + custom.length > 0) save.mutate({ fromTemplates, custom });
  };
  const included = rows.filter((r) => r.include).length;

  return (
    <>
      <Stepper current="services" slug={d.tenant.slug} status={d.tenant.status} />
      <h1 className="mb-2 text-2xl font-semibold">{t('onboarding.services.title')}</h1>
      {alreadyDone ? null : <p className="mb-4 text-neutral-600 dark:text-neutral-400">{t('onboarding.services.subtitle')}</p>}
      {alreadyDone ? (
        <Alert tone="success">
          {t('onboarding.services.alreadyDone')}{' '}
          <Link className="underline" to={`/t/${d.tenant.slug}/onboarding/plan`}>
            {t('common.continue')}
          </Link>
        </Alert>
      ) : null}
      {/* Saved already: only the way forward (the API refuses a second submit, which would duplicate them). */}
      {alreadyDone ? null : (
        <>
        {save.isError ? (
          <Alert tone="danger">
            {isApiError(save.error, 'PLAN_LIMIT_REACHED') ? t('onboarding.services.limit', { limit: save.error.body.limit }) : errorMessage(t, save.error)}
          </Alert>
        ) : null}
        <ul className="my-4 flex flex-col gap-3">
          {rows.map((r) => (
            <li key={r.key}>
              <Card className="flex flex-col gap-2">
                <Checkbox label={r.templateId ? r.name || t('services.name') : t('onboarding.services.custom')} checked={r.include} onChange={(e) => update(r.key, { include: e.target.checked })} />
                {r.include ? <RowEditor row={r} defs={defs} onChange={(patch) => update(r.key, patch)} /> : null}
              </Card>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            onClick={() =>
              setRows([...rows, { key: crypto.randomUUID(), templateId: null, include: true, name: '', priceType: 'fixed', price: '', duration: '', attrs: toInputs(defs) }])
            }
          >
            {t('onboarding.services.addOwn')}
          </Button>
          <Button disabled={included === 0 || save.isPending} onClick={submit}>
            {t('onboarding.services.submit', { count: included })}
          </Button>
        </div>
        </>
      )}
      <AbandonBusiness slug={d.tenant.slug} name={d.tenant.name} />
    </>
  );
}

/** B-02 step 7: invite app users and/or add roster members; skippable (§14.1 step 8). */
export function TeamStep() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const roster = useRoster(d.tenant.slug);
  const [adding, setAdding] = useState(false);
  if (d.tenant.status === 'pending') return <Navigate to={`/t/${d.tenant.slug}/onboarding`} replace />;
  const finish = `/t/${d.tenant.slug}/onboarding/finish`;
  return (
    <>
      <Stepper current="team" slug={d.tenant.slug} status={d.tenant.status} />
      <h1 className="mb-2 text-2xl font-semibold">{t('onboarding.team.title')}</h1>
      <p className="mb-4 text-neutral-600 dark:text-neutral-400">{t('onboarding.team.subtitle')}</p>
      <div className="flex flex-col gap-4">
        <Card className="flex flex-col gap-3">
          <h2 className="font-semibold">{t('onboarding.team.invite')}</h2>
          <InviteForm />
        </Card>
        <Card className="flex flex-col gap-3">
          <h2 className="font-semibold">{t('onboarding.team.roster')}</h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('team.rosterEmpty')}</p>
          {roster.data?.items.length ? (
            <ul className="list-inside list-disc">
              {roster.data.items.map((s) => (
                <li key={s.id}>{s.displayName}</li>
              ))}
            </ul>
          ) : null}
          {adding ? (
            <RosterForm onDone={() => setAdding(false)} />
          ) : (
            <div>
              <Button variant="secondary" onClick={() => setAdding(true)}>
                {t('team.addPerson')}
              </Button>
            </div>
          )}
        </Card>
        <div className="flex flex-wrap gap-3">
          <Link to={finish} className="inline-flex min-h-12 items-center rounded-lg bg-brand-600 px-4 font-medium text-white">
            {t('common.continue')}
          </Link>
          <Link to={finish} className="inline-flex min-h-12 items-center px-4 underline">
            {t('onboarding.team.skip')}
          </Link>
        </div>
      </div>
    </>
  );
}

/** B-02 step 6: pick a category template (or start from scratch), adjust, save version 1 (§14.1 step 7). */
export function LoyaltyStep() {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const navigate = useNavigate();
  const program = useProgram(d.tenant.slug);
  const templates = useLoyaltyTemplates(d.tenant.slug);
  const services = useServices(d.tenant.slug);
  const [chosen, setChosen] = useState<{ rules: ProgramRules | null } | null>(null);
  if (d.tenant.status === 'pending') return <Navigate to={`/t/${d.tenant.slug}/onboarding`} replace />;
  if (program.isPending || templates.isPending || services.isPending) return <Spinner label={t('common.loading')} />;
  const next = `/t/${d.tenant.slug}/onboarding/team`;
  const active = services.data?.items.filter((s) => s.status === 'active') ?? [];
  const existing = program.data?.version ?? null;
  return (
    <>
      <Stepper current="loyalty" slug={d.tenant.slug} status={d.tenant.status} />
      <h1 className="mb-2 text-2xl font-semibold">{t('onboarding.loyalty.title')}</h1>
      <p className="mb-4 text-neutral-600 dark:text-neutral-400">{t('loyalty.thresholdExplained')}</p>
      {existing && !chosen ? (
        <Alert tone="success">
          {t('onboarding.loyalty.saved')}{' '}
          <Link className="underline" to={next}>
            {t('common.continue')}
          </Link>
        </Alert>
      ) : null}
      {!chosen ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {templates.data?.items.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              disabled={!tpl.availableInPlan}
              onClick={() => setChosen({ rules: tpl.rules })}
              className="flex min-h-24 flex-col items-start gap-1 rounded-lg border border-neutral-200 p-4 text-start hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              <span className="font-semibold">{tpl.name}</span>
              <span className="text-sm text-neutral-600 dark:text-neutral-400">
                {t('onboarding.loyalty.templateLine', { required: tpl.rules.requiredPoints, unit: tpl.rules.unitLabelPlural, reward: tpl.rewardText })}
              </span>
              {!tpl.availableInPlan ? <span className="text-sm text-warning-600">{t('errors.EARNING_MODEL_NOT_IN_PLAN')}</span> : null}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setChosen({ rules: existing })}
            className="flex min-h-24 flex-col items-start justify-center gap-1 rounded-lg border border-dashed border-neutral-300 p-4 text-start dark:border-neutral-600"
          >
            <span className="font-semibold">{existing ? t('loyalty.change') : t('onboarding.loyalty.scratch')}</span>
          </button>
        </div>
      ) : (
        <Card className="mt-4">
          <RulesForm
            initial={chosen.rules}
            services={active}
            allowedModels={templates.data?.allowedModels ?? ['per_visit']}
            hasVersion={false}
            submitLabel={t('common.continue')}
            onCancel={() => setChosen(null)}
            onSaved={() => void navigate(next)}
          />
        </Card>
      )}
    </>
  );
}
