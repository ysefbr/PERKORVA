import { Alert, Badge, Button, Card, Checkbox, Field, Input, Select, Spinner } from '@lp/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, isApiError } from '../../lib/api.js';
import { errorMessage } from '../../lib/forms.js';
import { checkPriceAndDuration, millimesToInput, needsPrice, priceLabel } from '../../lib/format.js';
import { useTenantDetails } from '../../lib/outlet.js';
import { can, useCategoryTemplates, useInvalidateTenant, useRoster, useServices } from '../../lib/queries.js';
import type { AttributeDefinition, PriceType, Service, StaffMember } from '../../lib/types.js';
import { AttributeFields, setValues, toInputs, toPayload, type AttributeInputs } from './AttributeFields.js';

const PRICE_TYPES: PriceType[] = ['fixed', 'from', 'variable', 'free'];
interface Draft {
  name: string;
  description: string;
  priceType: PriceType;
  price: string;
  duration: string;
  status: 'active' | 'archived';
  staff: string[];
  attrs: AttributeInputs;
}

type DraftErrors = Partial<Record<'name' | 'price' | 'duration', string>> & { attr?: string | null };

function toDraft(defs: AttributeDefinition[], s?: Service): Draft {
  return {
    name: s?.name ?? '',
    description: s?.description ?? '',
    priceType: s?.priceType ?? 'fixed',
    price: millimesToInput(s?.priceMinor),
    duration: s?.durationMinutes?.toString() ?? '',
    status: s?.status ?? 'active',
    staff: s?.staffMemberIds ?? [],
    attrs: toInputs(defs, s?.attributes),
  };
}

function ServiceForm({ service, defs, roster, onDone }: { service?: Service; defs: AttributeDefinition[]; roster: StaffMember[]; onDone: () => void }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const [draft, setDraft] = useState<Draft>(() => toDraft(defs, service));
  const [errors, setErrors] = useState<DraftErrors>({});
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((x) => ({ ...x, [k]: v }));

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      service ? api(`/t/${d.tenant.slug}/services/${service.id}`, { method: 'PATCH', body }) : api(`/t/${d.tenant.slug}/services`, { method: 'POST', body }),
    onSuccess: async () => {
      await invalidate();
      onDone();
    },
    onError: (e) => {
      if (isApiError(e, 'NAME_TAKEN')) setErrors({ name: t('errors.NAME_TAKEN') });
      else if (isApiError(e, 'ATTRIBUTE_INVALID')) setErrors({ attr: typeof e.body.key === 'string' ? e.body.key : null });
    },
  });

  const submit = () => {
    const next: DraftErrors = {};
    if (!draft.name.trim()) next.name = t('validation.required');
    const checked = checkPriceAndDuration(draft.priceType, draft.price, draft.duration);
    if (checked.errors.price) next.price = t(checked.errors.price === 'required' ? 'validation.required' : 'services.priceInvalid');
    if (checked.errors.duration) next.duration = t('services.durationInvalid');
    const attrs = toPayload(defs, draft.attrs);
    if (attrs.invalid) next.attr = attrs.invalid;
    setErrors(next);
    if (Object.keys(next).length) return;

    const body: Record<string, unknown> = {
      name: draft.name.trim(),
      description: draft.description.trim() || null,
      priceType: draft.priceType,
      priceMinor: checked.priceMinor,
      durationMinutes: checked.durationMinutes,
    };
    if (roster.length) body.staffMemberIds = draft.staff;
    if (service) {
      body.status = draft.status;
      // Send only the attributes that changed, so editing a name never trips over an old value.
      const before = toPayload(defs, toInputs(defs, service.attributes)).values;
      const changed = Object.fromEntries(Object.entries(attrs.values).filter(([k, v]) => v !== before[k]));
      if (Object.keys(changed).length) body.attributes = changed;
    } else {
      body.attributes = setValues(attrs.values);
    }
    save.mutate(body);
  };

  const showError = save.isError && !isApiError(save.error, 'NAME_TAKEN') && !isApiError(save.error, 'ATTRIBUTE_INVALID');
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {showError ? <Alert tone="danger">{errorMessage(t, save.error)}</Alert> : null}
      {errors.attr && save.isError ? <Alert tone="danger">{t('services.attributeInvalid')}</Alert> : null}
      <Field id="svc-name" label={t('services.name')} error={errors.name}>
        <Input id="svc-name" value={draft.name} maxLength={80} invalid={!!errors.name} onChange={(e) => set('name', e.target.value)} />
      </Field>
      <Field id="svc-desc" label={t('services.description')}>
        <Input id="svc-desc" value={draft.description} maxLength={500} onChange={(e) => set('description', e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="svc-ptype" label={t('services.priceType')}>
          <Select id="svc-ptype" value={draft.priceType} onChange={(e) => set('priceType', e.target.value as PriceType)}>
            {PRICE_TYPES.map((p) => (
              <option key={p} value={p}>
                {t(`services.priceTypes.${p}`)}
              </option>
            ))}
          </Select>
        </Field>
        {needsPrice(draft.priceType) ? (
          <Field id="svc-price" label={t('services.price.label', { currency: d.tenant.currency })} hint="25.000" error={errors.price}>
            <Input id="svc-price" inputMode="decimal" dir="ltr" value={draft.price} invalid={!!errors.price} onChange={(e) => set('price', e.target.value)} />
          </Field>
        ) : null}
        <Field id="svc-duration" label={t('services.duration')} hint={t('services.durationHint')} error={errors.duration}>
          <Input id="svc-duration" inputMode="numeric" dir="ltr" value={draft.duration} invalid={!!errors.duration} onChange={(e) => set('duration', e.target.value)} />
        </Field>
      </div>
      <AttributeFields idPrefix="svc" defs={defs} inputs={draft.attrs} errorKey={errors.attr} onChange={(k, v) => set('attrs', { ...draft.attrs, [k]: v })} />
      {roster.length ? (
        <fieldset>
          <legend className="mb-1 text-sm font-medium">{t('services.staff')}</legend>
          <div className="flex flex-wrap gap-x-4">
            {roster.map((m) => (
              <Checkbox
                key={m.id}
                label={m.displayName}
                checked={draft.staff.includes(m.id)}
                onChange={(e) => set('staff', e.target.checked ? [...draft.staff, m.id] : draft.staff.filter((x) => x !== m.id))}
              />
            ))}
          </div>
        </fieldset>
      ) : null}
      {service ? (
        <Checkbox label={t('services.archived')} checked={draft.status === 'archived'} onChange={(e) => set('status', e.target.checked ? 'archived' : 'active')} />
      ) : null}
      <div className="flex gap-3">
        <Button type="submit" disabled={save.isPending}>
          {t('common.save')}
        </Button>
        <Button variant="secondary" onClick={onDone}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}

/** Values kept from a previous category: read-only, deletable (DEC-26, §14.6). */
function PreviousValues({ service }: { service: Service }) {
  const { t } = useTranslation();
  const d = useTenantDetails();
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const remove = useMutation({
    mutationFn: (definitionId: string) => api(`/t/${d.tenant.slug}/services/${service.id}/attribute-values/${definitionId}`, { method: 'DELETE' }),
    onSuccess: () => invalidate(),
  });
  if (!service.previousCategoryAttributes.length) return null;
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-neutral-600 dark:text-neutral-400">{t('services.previousValues', { count: service.previousCategoryAttributes.length })}</summary>
      <ul className="mt-2 flex flex-col gap-1">
        {service.previousCategoryAttributes.map((a) => (
          <li key={a.definitionId} className="flex items-center justify-between gap-3">
            <span>
              {a.label ?? a.key}: {String(a.value)}
            </span>
            {can(d, 'services:manage') ? (
              <button type="button" className="min-h-10 px-2 underline" disabled={remove.isPending} onClick={() => remove.mutate(a.definitionId)}>
                {t('services.deleteValue')}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

function attributeBadge(def: AttributeDefinition, value: unknown, t: (k: string) => string): string {
  if (def.dataType === 'boolean') return `${def.label ?? def.key}: ${value ? t('common.yes') : t('common.no')}`;
  if (def.dataType === 'enum') return def.enumOptions?.find((o) => o.value === value)?.label ?? String(value);
  return `${def.label ?? def.key}: ${String(value)}`;
}

/** Category suggestions not used yet (B-14 "Add from suggestions"). */
function Suggestions({ used, onClose }: { used: Set<string>; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const templates = useCategoryTemplates(d.category.code);
  const invalidate = useInvalidateTenant(d.tenant.slug);
  const add = useMutation({
    mutationFn: (tpl: { id: string; name: string | null; priceType: PriceType; defaultPrice: { amountMinor: number } | null; defaultDurationMinutes: number | null }) =>
      api(`/t/${d.tenant.slug}/services`, {
        method: 'POST',
        body: {
          sourceTemplateId: tpl.id,
          name: tpl.name ?? '',
          priceType: tpl.priceType,
          priceMinor: needsPrice(tpl.priceType) ? (tpl.defaultPrice?.amountMinor ?? 0) : null,
          durationMinutes: tpl.defaultDurationMinutes,
        },
      }),
    onSuccess: () => invalidate(),
  });
  const items = templates.data?.services.filter((s) => !used.has(s.id)) ?? [];
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">{t('services.suggestions')}</h2>
        <Button variant="secondary" onClick={onClose}>
          {t('common.close')}
        </Button>
      </div>
      {add.isError ? <Alert tone="danger">{errorMessage(t, add.error)}</Alert> : null}
      {templates.isPending ? <Spinner label={t('common.loading')} /> : null}
      {templates.data && !items.length ? <p className="text-neutral-500">{t('services.suggestionsNone')}</p> : null}
      <ul className="flex flex-col gap-2">
        {items.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {s.name} · <span className="text-neutral-500">{priceLabel(t, i18n.language, { priceType: s.priceType, priceMinor: s.defaultPrice?.amountMinor ?? null })}</span>
            </span>
            <Button variant="secondary" disabled={add.isPending} onClick={() => add.mutate(s)}>
              {t('services.add')}
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** B-14 Services (`/t/:slug/services`, catalog:read; editing services:manage). */
export function Services() {
  const { t, i18n } = useTranslation();
  const d = useTenantDetails();
  const services = useServices(d.tenant.slug);
  const roster = useRoster(d.tenant.slug);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [suggest, setSuggest] = useState(false);
  const manage = can(d, 'services:manage');

  if (services.isPending) return <Spinner label={t('common.loading')} />;
  if (services.isError) return <Alert tone="danger">{errorMessage(t, services.error)}</Alert>;
  const defs = services.data.attributeDefinitions;
  const activeRoster = roster.data?.items.filter((m) => m.status === 'active') ?? [];
  const all = services.data.items;
  const visible = all.filter((s) => showArchived || s.status === 'active');
  const used = new Set(all.map((s) => s.sourceTemplateId).filter((x): x is string => !!x));
  const hasDuration = visible.some((s) => s.durationMinutes !== null);
  const limit = d.entitlements.values.services_limit;
  const activeCount = all.filter((s) => s.status === 'active').length;
  const atLimit = typeof limit === 'number' && activeCount >= limit;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t('services.title')}</h1>
        {manage && editing === null ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={atLimit} onClick={() => setSuggest(true)}>
              {t('services.fromSuggestions')}
            </Button>
            <Button disabled={atLimit} onClick={() => setEditing('new')}>
              {t('services.new')}
            </Button>
          </div>
        ) : null}
      </div>
      {atLimit ? <Alert tone="info">{t('errors.PLAN_LIMIT_REACHED', { current: activeCount, limit })}</Alert> : null}
      {suggest && manage ? <Suggestions used={used} onClose={() => setSuggest(false)} /> : null}
      {editing === 'new' ? (
        <Card>
          <ServiceForm defs={defs} roster={activeRoster} onDone={() => setEditing(null)} />
        </Card>
      ) : null}
      {all.length === 0 && editing === null ? (
        <Card className="flex flex-col items-start gap-3">
          <p>{t('services.empty')}</p>
          {manage ? <Button onClick={() => setSuggest(true)}>{t('services.fromSuggestions')}</Button> : null}
        </Card>
      ) : null}
      {all.some((s) => s.status === 'archived') ? <Checkbox label={t('services.showArchived')} checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> : null}
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {visible.map((s) => (
          <li key={s.id} className={editing === s.id ? 'md:col-span-2' : ''}>
            <Card className="flex h-full flex-col justify-between">
              {editing === s.id ? (
                <ServiceForm service={s} defs={defs} roster={activeRoster} onDone={() => setEditing(null)} />
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-base font-bold tracking-tight">{s.name}</p>
                        {s.status === 'archived' ? <Badge>{t('services.archived')}</Badge> : null}
                        {s.detailsIncomplete ? <Badge tone="warning">{t('services.incomplete')}</Badge> : null}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                        <span className="inline-flex items-center rounded-lg bg-brand-50 px-2.5 py-0.5 font-semibold text-brand-700 dark:bg-accent-cyan/15 dark:text-accent-cyan" dir="ltr">
                          {priceLabel(t, i18n.language, s)}
                        </span>
                        {hasDuration && s.durationMinutes ? (
                          <span className="text-xs font-medium text-neutral-500">{t('services.minutes', { count: s.durationMinutes })}</span>
                        ) : null}
                      </div>
                    </div>
                    {manage ? (
                      <Button variant="secondary" onClick={() => setEditing(s.id)}>
                        {t('common.edit')}
                      </Button>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {defs
                      .filter((def) => s.attributes[def.key] !== undefined && s.attributes[def.key] !== null)
                      .map((def) => (
                        <Badge key={def.key} tone="brand">
                          {attributeBadge(def, s.attributes[def.key], t)}
                        </Badge>
                      ))}
                    {activeRoster
                      .filter((m) => s.staffMemberIds.includes(m.id))
                      .map((m) => (
                        <Badge key={m.id}>{m.displayName}</Badge>
                      ))}
                  </div>
                  <PreviousValues service={s} />
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
