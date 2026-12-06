import { Alert, Badge, Button, Card, CATEGORY_ICON_KEYS, CategoryIcon, Checkbox, Field, Input, Select, Skeleton, TableWrap, Tabs } from '@lp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError, errorText } from '../lib/api.js';
import { fromMillimes, toMillimes, tnd } from '../lib/format.js';
import { REAUTH_CANCELLED, useReauth } from '../Shell.js';
import { loc, ReasonDialog } from './common.js';

/** A-15 Business categories (platform:categories): list and editor (general, templates, attributes, preview). */
type L = { fr: string; ar?: string; en?: string };
const CAPS = ['service_attributes', 'appointments', 'vehicles', 'prepaid_packages', 'product_sales'] as const;
const FUTURE = new Set(['appointments', 'vehicles', 'prepaid_packages', 'product_sales']);

interface Cat {
  id: string;
  code: string;
  name: L;
  description: L | null;
  iconKey: string;
  status: 'active' | 'hidden' | 'retired';
  unitLabelSingular: L;
  unitLabelPlural: L;
  capabilities: string[];
  sortOrder: number;
  tenants: number;
  serviceTemplates: ServiceTpl[];
  loyaltyTemplates: LoyaltyTpl[];
  attributes: Attr[];
}
interface ServiceTpl {
  id: string;
  name: L;
  priceType: 'fixed' | 'from' | 'variable' | 'free';
  defaultPriceMinor: number | null;
  defaultDurationMinutes: number | null;
  loyaltyEligible: boolean;
  loyaltyPoints: number | null;
  sortOrder: number;
}
interface LoyaltyTpl {
  id: string;
  code: string;
  isDefault: boolean;
  name: L;
  earningModel: 'per_visit' | 'per_service' | 'per_amount';
  pointsPerVisit: number | null;
  amountUnitMinor: number | null;
  pointsPerAmountUnit: number | null;
  maxPointsPerVisit: number | null;
  requiredPoints: number;
  rewardType: 'free_service' | 'discount_percent' | 'discount_amount' | 'custom';
  rewardName: L;
  rewardServiceTemplateId: string | null;
  rewardDiscountBp: number | null;
  rewardAmountMinor: number | null;
  rewardValidityDays: number | null;
  minMinutesBetweenVisits: number;
  sortOrder: number;
}
interface Attr {
  id: string;
  key: string;
  label: L;
  dataType: 'text' | 'integer' | 'decimal' | 'boolean' | 'enum';
  enumOptions: { value: string; label: L }[] | null;
  isRequired: boolean;
  status: 'active' | 'retired';
  sortOrder: number;
}

/** fr (required), ar, en inputs for one localized value. */
function LocalizedInput({ id, label, value, onChange }: { id: string; label: string; value: L; onChange: (v: L) => void }) {
  const set = (k: 'fr' | 'ar' | 'en', v: string) => {
    const next: L = { ...value, [k]: v };
    if (k !== 'fr' && !v) delete next[k];
    onChange(next);
  };
  return (
    <fieldset className="grid gap-2 md:grid-cols-3">
      <legend className="mb-1 text-sm font-medium">{label}</legend>
      <Input aria-label={`${label} (fr)`} id={`${id}-fr`} placeholder="Français" value={value.fr} onChange={(e) => set('fr', e.target.value)} />
      <Input aria-label={`${label} (ar)`} id={`${id}-ar`} placeholder="العربية" dir="rtl" value={value.ar ?? ''} onChange={(e) => set('ar', e.target.value)} />
      <Input aria-label={`${label} (en)`} id={`${id}-en`} placeholder="English" value={value.en ?? ''} onChange={(e) => set('en', e.target.value)} />
    </fieldset>
  );
}

const errOf = (t: Parameters<typeof errorText>[0], e: unknown) => {
  if (!e || (e instanceof ApiError && e.code === REAUTH_CANCELLED)) return null;
  if (e instanceof ApiError) {
    const list = (e.body.errors as { path: string; message: string }[] | undefined) ?? [];
    if (list.length) return `${errorText(t, e)} ${list.map((x) => `${x.path}: ${x.message}`).join(' · ')}`;
  }
  return errorText(t, e);
};

export function Categories() {
  const { t, i18n } = useTranslation();
  const list = useQuery({ queryKey: ['categories'], queryFn: () => api<{ items: (Omit<Cat, 'serviceTemplates' | 'loyaltyTemplates' | 'attributes'> & { serviceTemplates: number; loyaltyTemplates: number; attributes: number })[] }>('/categories') });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t('nav.categories')}</h1>
        <Link className="inline-flex min-h-12 items-center rounded-lg bg-brand-600 px-4 font-medium text-white" to="/categories/new">
          {t('cat.new')}
        </Link>
      </div>
      <Alert tone="info">{t('cat.note')}</Alert>
      {list.isPending ? <Skeleton className="h-40" /> : null}
      {list.isError ? <Alert tone="danger">{errorText(t, list.error)}</Alert> : null}
      {list.data ? (
        <TableWrap>
          <table className="w-full min-w-[36rem] text-sm">
          <thead className="text-neutral-500">
            <tr>
              <th className="py-2 text-start font-medium">{t('p10.category')}</th>
              <th className="py-2 text-start font-medium">{t('cat.code')}</th>
              <th className="py-2 text-start font-medium">{t('common.status')}</th>
              <th className="py-2 text-end font-medium">{t('cat.tenants')}</th>
              <th className="py-2 text-end font-medium">{t('cat.templates')}</th>
              <th className="py-2 text-end font-medium">{t('cat.attributes')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
            {list.data.items.map((c) => (
              <tr key={c.id}>
                <td className="py-2">
                  <Link className="inline-flex items-center gap-2 underline" to={`/categories/${c.id}`}>
                    <CategoryIcon iconKey={c.iconKey} className="size-4" />
                    {loc(c.name, i18n.language)}
                  </Link>
                </td>
                <td className="py-2 font-mono">{c.code}</td>
                <td className="py-2">
                  <Badge tone={c.status === 'active' ? 'success' : c.status === 'hidden' ? 'warning' : 'danger'}>{t(`catStatus.${c.status}`)}</Badge>
                </td>
                <td className="py-2 text-end">{c.tenants}</td>
                <td className="py-2 text-end">
                  {c.serviceTemplates} / {c.loyaltyTemplates}
                </td>
                <td className="py-2 text-end">{c.attributes}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </TableWrap>
      ) : null}
    </div>
  );
}

function General({ cat, onSaved }: { cat: Cat | null; onSaved: (id: string) => void }) {
  const { t } = useTranslation();
  const { run, dialog } = useReauth();
  const empty: L = { fr: '' };
  const [f, setF] = useState({
    code: cat?.code ?? '',
    name: cat?.name ?? empty,
    iconKey: cat?.iconKey ?? 'store',
    status: cat?.status ?? 'active',
    unitLabelSingular: cat?.unitLabelSingular ?? { fr: 'visite', en: 'visit', ar: 'زيارة' },
    unitLabelPlural: cat?.unitLabelPlural ?? { fr: 'visites', en: 'visits', ar: 'زيارات' },
    capabilities: cat?.capabilities ?? ['service_attributes'],
    sortOrder: cat?.sortOrder ?? 0,
  });
  const [retiring, setRetiring] = useState(false);
  const save = useMutation({
    mutationFn: (reason?: string) =>
      run(() =>
        cat
          ? api<{ id: string }>(`/categories/${cat.id}`, { method: 'PATCH', body: { name: f.name, iconKey: f.iconKey, status: f.status, unitLabelSingular: f.unitLabelSingular, unitLabelPlural: f.unitLabelPlural, capabilities: f.capabilities, sortOrder: f.sortOrder, ...(reason ? { reason } : {}) } }).then(() => ({ id: cat.id }))
          : api<{ id: string }>('/categories', { method: 'POST', body: f }),
      ),
    onSuccess: (r) => {
      setRetiring(false);
      onSaved(r.id);
    },
  });
  const retire = cat && f.status === 'retired' && cat.status !== 'retired';
  return (
    <Card className="flex flex-col gap-4">
      <div className="grid gap-3 md:grid-cols-3">
        <Field id="c-code" label={t('cat.code')} hint={cat ? t('cat.codeFixed') : t('cat.codeHint')}>
          <Input id="c-code" dir="ltr" disabled={!!cat} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase() })} />
        </Field>
        <Field id="c-icon" label={t('cat.icon')}>
          <span className="flex items-center gap-2">
            <Select id="c-icon" value={f.iconKey} onChange={(e) => setF({ ...f, iconKey: e.target.value })}>
              {CATEGORY_ICON_KEYS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </Select>
            <CategoryIcon iconKey={f.iconKey} className="size-8 text-brand-600" />
          </span>
        </Field>
        <Field id="c-status" label={t('common.status')}>
          <Select id="c-status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Cat['status'] })}>
            {(['active', 'hidden', 'retired'] as const).map((s) => (
              <option key={s} value={s}>
                {t(`catStatus.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <LocalizedInput id="c-name" label={t('cat.name')} value={f.name} onChange={(name) => setF({ ...f, name })} />
      <LocalizedInput id="c-us" label={t('cat.unitSingular')} value={f.unitLabelSingular} onChange={(v) => setF({ ...f, unitLabelSingular: v })} />
      <LocalizedInput id="c-up" label={t('cat.unitPlural')} value={f.unitLabelPlural} onChange={(v) => setF({ ...f, unitLabelPlural: v })} />
      <fieldset className="flex flex-wrap gap-4">
        <legend className="mb-1 text-sm font-medium">{t('cat.capabilities')}</legend>
        {CAPS.map((c) => (
          <Checkbox
            key={c}
            label={`${t(`capability.${c}`)}${FUTURE.has(c) ? ` (${t('cat.notYet')})` : ''}`}
            checked={f.capabilities.includes(c)}
            disabled={FUTURE.has(c) && !f.capabilities.includes(c)}
            onChange={(e) => setF({ ...f, capabilities: e.target.checked ? [...f.capabilities, c] : f.capabilities.filter((x) => x !== c) })}
          />
        ))}
      </fieldset>
      {retire ? <Alert tone="warning">{t('cat.retireWarning', { count: cat.tenants })}</Alert> : null}
      {save.isError && !retiring ? <Alert tone="danger">{errOf(t, save.error)}</Alert> : null}
      <div>
        <Button disabled={!f.name.fr || !f.code || save.isPending} onClick={() => (retire ? setRetiring(true) : save.mutate(undefined))}>
          {cat ? t('common.save') : t('cat.create')}
        </Button>
      </div>
      {retiring ? <ReasonDialog title={t('cat.retire')} body={t('cat.retireWarning', { count: cat?.tenants ?? 0 })} confirmLabel={t('cat.retire')} danger pending={save.isPending} error={errOf(t, save.error)} onConfirm={(r) => save.mutate(r)} onClose={() => setRetiring(false)} /> : null}
      {dialog}
    </Card>
  );
}

function ServiceTemplates({ cat, refresh }: { cat: Cat; refresh: () => void }) {
  const { t, i18n } = useTranslation();
  const blank = { name: { fr: '' } as L, priceType: 'fixed' as ServiceTpl['priceType'], price: '', duration: '', points: '', sortOrder: String(cat.serviceTemplates.length + 1) };
  const [edit, setEdit] = useState<{ id: string | null; f: typeof blank } | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const f = edit!.f;
      const priced = f.priceType === 'fixed' || f.priceType === 'from';
      const body = { name: f.name, priceType: f.priceType, defaultPriceMinor: priced ? toMillimes(f.price) : null, defaultDurationMinutes: f.duration ? Number(f.duration) : null, loyaltyPoints: f.points ? Number(f.points) : null, sortOrder: Number(f.sortOrder) || 0 };
      return edit!.id ? api(`/categories/${cat.id}/service-templates/${edit!.id}`, { method: 'PATCH', body }) : api(`/categories/${cat.id}/service-templates`, { method: 'POST', body });
    },
    onSuccess: () => {
      setEdit(null);
      refresh();
    },
  });
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col divide-y divide-neutral-200 rounded-xl border border-neutral-200 text-sm dark:divide-neutral-700 dark:border-neutral-700">
        {cat.serviceTemplates.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
            <span>
              {s.sortOrder}. {loc(s.name, i18n.language)} · {t(`priceType.${s.priceType}`)}
              {s.defaultPriceMinor !== null ? <span dir="ltr"> · {tnd(s.defaultPriceMinor, i18n.language)}</span> : null}
              {s.loyaltyPoints ? ` · ${s.loyaltyPoints} pt` : ''}
            </span>
            <Button variant="secondary" onClick={() => setEdit({ id: s.id, f: { name: s.name, priceType: s.priceType, price: fromMillimes(s.defaultPriceMinor), duration: s.defaultDurationMinutes ? String(s.defaultDurationMinutes) : '', points: s.loyaltyPoints ? String(s.loyaltyPoints) : '', sortOrder: String(s.sortOrder) } })}>
              {t('common.edit')}
            </Button>
          </li>
        ))}
      </ul>
      {!edit ? (
        <div>
          <Button onClick={() => setEdit({ id: null, f: blank })}>{t('cat.addService')}</Button>
        </div>
      ) : (
        <Card className="flex flex-col gap-3">
          <LocalizedInput id="st-name" label={t('cat.name')} value={edit.f.name} onChange={(name) => setEdit({ ...edit, f: { ...edit.f, name } })} />
          <div className="grid gap-3 md:grid-cols-5">
            <Field id="st-pt" label={t('cat.priceType')}>
              <Select id="st-pt" value={edit.f.priceType} onChange={(e) => setEdit({ ...edit, f: { ...edit.f, priceType: e.target.value as ServiceTpl['priceType'] } })}>
                {(['fixed', 'from', 'variable', 'free'] as const).map((p) => (
                  <option key={p} value={p}>
                    {t(`priceType.${p}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="st-price" label={t('cat.price')}>
              <Input id="st-price" dir="ltr" inputMode="decimal" disabled={!['fixed', 'from'].includes(edit.f.priceType)} value={edit.f.price} onChange={(e) => setEdit({ ...edit, f: { ...edit.f, price: e.target.value } })} />
            </Field>
            <Field id="st-dur" label={t('cat.duration')}>
              <Input id="st-dur" type="number" min={1} dir="ltr" value={edit.f.duration} onChange={(e) => setEdit({ ...edit, f: { ...edit.f, duration: e.target.value } })} />
            </Field>
            <Field id="st-pts" label={t('cat.points')} hint={t('cat.pointsHint')}>
              <Input id="st-pts" type="number" min={1} dir="ltr" value={edit.f.points} onChange={(e) => setEdit({ ...edit, f: { ...edit.f, points: e.target.value } })} />
            </Field>
            <Field id="st-sort" label={t('cat.order')}>
              <Input id="st-sort" type="number" min={0} dir="ltr" value={edit.f.sortOrder} onChange={(e) => setEdit({ ...edit, f: { ...edit.f, sortOrder: e.target.value } })} />
            </Field>
          </div>
          {save.isError ? <Alert tone="danger">{errOf(t, save.error)}</Alert> : null}
          <div className="flex gap-3">
            <Button disabled={!edit.f.name.fr || save.isPending} onClick={() => save.mutate()}>
              {t('common.save')}
            </Button>
            <Button variant="secondary" onClick={() => setEdit(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

function LoyaltyTemplates({ cat, refresh }: { cat: Cat; refresh: () => void }) {
  const { t, i18n } = useTranslation();
  const blank: Omit<LoyaltyTpl, 'id'> = { code: '', isDefault: cat.loyaltyTemplates.length === 0, name: { fr: '' }, earningModel: 'per_visit', pointsPerVisit: 1, amountUnitMinor: null, pointsPerAmountUnit: null, maxPointsPerVisit: null, requiredPoints: 10, rewardType: 'custom', rewardName: { fr: '' }, rewardServiceTemplateId: null, rewardDiscountBp: null, rewardAmountMinor: null, rewardValidityDays: 90, minMinutesBetweenVisits: 0, sortOrder: cat.loyaltyTemplates.length + 1 };
  const [edit, setEdit] = useState<{ id: string | null; f: Omit<LoyaltyTpl, 'id'> } | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const f = edit!.f;
      const m = f.earningModel;
      const r = f.rewardType;
      const body = {
        ...f,
        pointsPerVisit: m === 'per_visit' ? f.pointsPerVisit : null,
        amountUnitMinor: m === 'per_amount' ? f.amountUnitMinor : null,
        pointsPerAmountUnit: m === 'per_amount' ? f.pointsPerAmountUnit : null,
        maxPointsPerVisit: m === 'per_visit' ? null : f.maxPointsPerVisit,
        rewardServiceTemplateId: r === 'free_service' ? f.rewardServiceTemplateId : null,
        rewardDiscountBp: r === 'discount_percent' ? f.rewardDiscountBp : null,
        rewardAmountMinor: r === 'discount_amount' ? f.rewardAmountMinor : null,
      };
      return edit!.id ? api(`/categories/${cat.id}/loyalty-templates/${edit!.id}`, { method: 'PATCH', body }) : api(`/categories/${cat.id}/loyalty-templates`, { method: 'POST', body });
    },
    onSuccess: () => {
      setEdit(null);
      refresh();
    },
  });
  const num = (v: string) => (v === '' ? null : Number(v));
  const set = (patch: Partial<Omit<LoyaltyTpl, 'id'>>) => setEdit((e) => (e ? { ...e, f: { ...e.f, ...patch } } : e));
  const f = edit?.f;
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col divide-y divide-neutral-200 rounded-xl border border-neutral-200 text-sm dark:divide-neutral-700 dark:border-neutral-700">
        {cat.loyaltyTemplates.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
            <span>
              {loc(l.name, i18n.language)} {l.isDefault ? <Badge tone="brand">{t('cat.default')}</Badge> : null} · {t(`models.${l.earningModel}`)} · {l.requiredPoints} → {loc(l.rewardName, i18n.language)}
            </span>
            <Button variant="secondary" onClick={() => setEdit({ id: l.id, f: { ...l } })}>
              {t('common.edit')}
            </Button>
          </li>
        ))}
      </ul>
      {!edit || !f ? (
        <div>
          <Button onClick={() => setEdit({ id: null, f: blank })}>{t('cat.addLoyalty')}</Button>
        </div>
      ) : (
        <Card className="flex flex-col gap-3">
          <div className="grid gap-3 md:grid-cols-4">
            <Field id="lt-code" label={t('cat.code')}>
              <Input id="lt-code" dir="ltr" value={f.code} onChange={(e) => set({ code: e.target.value.toLowerCase() })} />
            </Field>
            <Field id="lt-model" label={t('ent.earning_models')}>
              <Select id="lt-model" value={f.earningModel} onChange={(e) => set({ earningModel: e.target.value as LoyaltyTpl['earningModel'] })}>
                {(['per_visit', 'per_service', 'per_amount'] as const).map((m) => (
                  <option key={m} value={m}>
                    {t(`models.${m}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="lt-req" label={t('cat.required')}>
              <Input id="lt-req" type="number" min={1} dir="ltr" value={f.requiredPoints} onChange={(e) => set({ requiredPoints: Number(e.target.value) })} />
            </Field>
            <Field id="lt-cool" label={t('cat.cooldown')}>
              <Input id="lt-cool" type="number" min={0} dir="ltr" value={f.minMinutesBetweenVisits} onChange={(e) => set({ minMinutesBetweenVisits: Number(e.target.value) })} />
            </Field>
            {f.earningModel === 'per_visit' ? (
              <Field id="lt-ppv" label={t('cat.pointsPerVisit')}>
                <Input id="lt-ppv" type="number" min={1} dir="ltr" value={f.pointsPerVisit ?? ''} onChange={(e) => set({ pointsPerVisit: num(e.target.value) })} />
              </Field>
            ) : null}
            {f.earningModel === 'per_amount' ? (
              <>
                <Field id="lt-unit" label={t('cat.amountUnit')}>
                  <Input id="lt-unit" dir="ltr" inputMode="decimal" value={fromMillimes(f.amountUnitMinor)} onChange={(e) => set({ amountUnitMinor: toMillimes(e.target.value) ?? null })} />
                </Field>
                <Field id="lt-ppa" label={t('cat.pointsPerUnit')}>
                  <Input id="lt-ppa" type="number" min={1} dir="ltr" value={f.pointsPerAmountUnit ?? ''} onChange={(e) => set({ pointsPerAmountUnit: num(e.target.value) })} />
                </Field>
              </>
            ) : null}
            {f.earningModel !== 'per_visit' ? (
              <Field id="lt-max" label={t('cat.maxPerVisit')}>
                <Input id="lt-max" type="number" min={1} dir="ltr" value={f.maxPointsPerVisit ?? ''} onChange={(e) => set({ maxPointsPerVisit: num(e.target.value) })} />
              </Field>
            ) : null}
          </div>
          <LocalizedInput id="lt-name" label={t('cat.name')} value={f.name} onChange={(name) => set({ name })} />
          <div className="grid gap-3 md:grid-cols-4">
            <Field id="lt-rt" label={t('cat.rewardType')}>
              <Select id="lt-rt" value={f.rewardType} onChange={(e) => set({ rewardType: e.target.value as LoyaltyTpl['rewardType'] })}>
                {(['free_service', 'discount_percent', 'discount_amount', 'custom'] as const).map((r) => (
                  <option key={r} value={r}>
                    {t(`rewardType.${r}`)}
                  </option>
                ))}
              </Select>
            </Field>
            {f.rewardType === 'free_service' ? (
              <Field id="lt-svc" label={t('cat.rewardService')}>
                <Select id="lt-svc" value={f.rewardServiceTemplateId ?? ''} onChange={(e) => set({ rewardServiceTemplateId: e.target.value || null })}>
                  <option value="">—</option>
                  {cat.serviceTemplates.map((s) => (
                    <option key={s.id} value={s.id}>
                      {loc(s.name, i18n.language)}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            {f.rewardType === 'discount_percent' ? (
              <Field id="lt-bp" label={t('cat.percent')}>
                <Input id="lt-bp" type="number" min={1} max={100} dir="ltr" value={f.rewardDiscountBp ? f.rewardDiscountBp / 100 : ''} onChange={(e) => set({ rewardDiscountBp: e.target.value ? Math.round(Number(e.target.value) * 100) : null })} />
              </Field>
            ) : null}
            {f.rewardType === 'discount_amount' ? (
              <Field id="lt-amt" label={t('cat.amount')}>
                <Input id="lt-amt" dir="ltr" inputMode="decimal" value={fromMillimes(f.rewardAmountMinor)} onChange={(e) => set({ rewardAmountMinor: toMillimes(e.target.value) ?? null })} />
              </Field>
            ) : null}
            <Field id="lt-val" label={t('cat.validity')}>
              <Input id="lt-val" type="number" min={1} dir="ltr" value={f.rewardValidityDays ?? ''} onChange={(e) => set({ rewardValidityDays: num(e.target.value) })} />
            </Field>
          </div>
          <LocalizedInput id="lt-rn" label={t('cat.rewardName')} value={f.rewardName} onChange={(rewardName) => set({ rewardName })} />
          <Checkbox label={t('cat.makeDefault')} checked={f.isDefault} onChange={(e) => set({ isDefault: e.target.checked })} />
          {save.isError ? <Alert tone="danger">{errOf(t, save.error)}</Alert> : null}
          <div className="flex gap-3">
            <Button disabled={!f.code || !f.name.fr || !f.rewardName.fr || save.isPending} onClick={() => save.mutate()}>
              {t('common.save')}
            </Button>
            <Button variant="secondary" onClick={() => setEdit(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

function Attributes({ cat, refresh }: { cat: Cat; refresh: () => void }) {
  const { t, i18n } = useTranslation();
  const [f, setF] = useState<{ key: string; label: L; dataType: Attr['dataType']; isRequired: boolean; options: string } | null>(null);
  const create = useMutation({
    mutationFn: () => {
      const options = f!.dataType === 'enum' ? f!.options.split(',').map((o) => o.trim()).filter(Boolean).map((o) => ({ value: o.toLowerCase().replace(/[^a-z0-9_]/g, '_'), label: { fr: o } })) : null;
      return api(`/categories/${cat.id}/attributes`, { method: 'POST', body: { key: f!.key, label: f!.label, dataType: f!.dataType, isRequired: f!.isRequired, enumOptions: options, sortOrder: cat.attributes.length + 1 } });
    },
    onSuccess: () => {
      setF(null);
      refresh();
    },
  });
  const patch = useMutation({ mutationFn: (v: { id: string; body: Record<string, unknown> }) => api(`/categories/${cat.id}/attributes/${v.id}`, { method: 'PATCH', body: v.body }), onSuccess: refresh });
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col divide-y divide-neutral-200 rounded-xl border border-neutral-200 text-sm dark:divide-neutral-700 dark:border-neutral-700">
        {cat.attributes.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
            <span>
              <span className="font-mono">{a.key}</span> · {loc(a.label, i18n.language)} · {t(`dataType.${a.dataType}`)}
              {a.isRequired ? ` · ${t('cat.required_')}` : ''}
              {a.enumOptions ? ` · ${a.enumOptions.map((o) => loc(o.label, i18n.language)).join(', ')}` : ''} {a.status === 'retired' ? <Badge tone="danger">{t('catStatus.retired')}</Badge> : null}
            </span>
            <span className="flex gap-2">
              <Button variant="secondary" disabled={patch.isPending} onClick={() => patch.mutate({ id: a.id, body: { isRequired: !a.isRequired } })}>
                {a.isRequired ? t('cat.makeOptional') : t('cat.makeRequired')}
              </Button>
              <Button variant="secondary" disabled={patch.isPending} onClick={() => patch.mutate({ id: a.id, body: { status: a.status === 'active' ? 'retired' : 'active' } })}>
                {a.status === 'active' ? t('cat.retire') : t('cat.restore')}
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {patch.isError ? <Alert tone="danger">{errOf(t, patch.error)}</Alert> : null}
      {!f ? (
        <div>
          <Button onClick={() => setF({ key: '', label: { fr: '' }, dataType: 'text', isRequired: false, options: '' })}>{t('cat.addAttribute')}</Button>
        </div>
      ) : (
        <Card className="flex flex-col gap-3">
          <div className="grid gap-3 md:grid-cols-3">
            <Field id="at-key" label={t('cat.key')} hint={t('cat.keyHint')}>
              <Input id="at-key" dir="ltr" value={f.key} onChange={(e) => setF({ ...f, key: e.target.value.toLowerCase() })} />
            </Field>
            <Field id="at-type" label={t('cat.dataType')}>
              <Select id="at-type" value={f.dataType} onChange={(e) => setF({ ...f, dataType: e.target.value as Attr['dataType'] })}>
                {(['text', 'integer', 'decimal', 'boolean', 'enum'] as const).map((d) => (
                  <option key={d} value={d}>
                    {t(`dataType.${d}`)}
                  </option>
                ))}
              </Select>
            </Field>
            {f.dataType === 'enum' ? (
              <Field id="at-opt" label={t('cat.options')} hint={t('cat.optionsHint')}>
                <Input id="at-opt" value={f.options} onChange={(e) => setF({ ...f, options: e.target.value })} />
              </Field>
            ) : null}
          </div>
          <LocalizedInput id="at-label" label={t('cat.label')} value={f.label} onChange={(label) => setF({ ...f, label })} />
          <Checkbox label={t('cat.required_')} checked={f.isRequired} onChange={(e) => setF({ ...f, isRequired: e.target.checked })} />
          {create.isError ? <Alert tone="danger">{errOf(t, create.error)}</Alert> : null}
          <div className="flex gap-3">
            <Button disabled={!f.key || !f.label.fr || create.isPending} onClick={() => create.mutate()}>
              {t('common.save')}
            </Button>
            <Button variant="secondary" onClick={() => setF(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

/** "What a new business sees": the onboarding data in each language. */
function Preview({ cat }: { cat: Cat }) {
  const { t } = useTranslation();
  const [lang, setLang] = useState<'fr' | 'ar' | 'en'>('fr');
  const def = cat.loyaltyTemplates.find((l) => l.isDefault) ?? cat.loyaltyTemplates[0];
  return (
    <Card className="flex flex-col gap-3" >
      <Tabs label={t('cat.preview')} value={lang} onChange={setLang} tabs={(['fr', 'ar', 'en'] as const).map((l) => ({ id: l, label: l.toUpperCase() }))} />
      <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="flex flex-col gap-2 text-sm">
        <p className="flex items-center gap-2 text-lg font-semibold">
          <CategoryIcon iconKey={cat.iconKey} className="size-6 text-brand-600" />
          {loc(cat.name, lang)}
        </p>
        <p>{cat.serviceTemplates.map((s) => loc(s.name, lang)).join(' · ') || '—'}</p>
        <p>{cat.attributes.filter((a) => a.status === 'active').map((a) => `${loc(a.label, lang)}${a.isRequired ? ' *' : ''}`).join(' · ') || '—'}</p>
        {def ? (
          <p>
            {def.requiredPoints} {loc(cat.unitLabelPlural, lang)} → {loc(def.rewardName, lang)}
          </p>
        ) : null}
      </div>
    </Card>
  );
}

export function CategoryEditor() {
  const { id = 'new' } = useParams();
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'general' | 'services' | 'loyalty' | 'attributes' | 'preview'>('general');
  const q = useQuery({ queryKey: ['category', id], enabled: id !== 'new', queryFn: () => api<Cat>(`/categories/${id}`) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['category', id] });
  if (id === 'new') {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold">{t('cat.new')}</h1>
        <General cat={null} onSaved={(newId) => void navigate(`/categories/${newId}`, { replace: true })} />
      </div>
    );
  }
  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.isError) return <Alert tone="danger">{errorText(t, q.error)}</Alert>;
  const cat = q.data;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="flex items-center gap-2 text-2xl font-semibold">
        <CategoryIcon iconKey={cat.iconKey} className="size-7 text-brand-600" />
        {loc(cat.name, i18n.language)} <span className="font-mono text-sm text-neutral-500">{cat.code}</span>
      </h1>
      <p className="text-sm text-neutral-500">{t('cat.usedBy', { count: cat.tenants })}</p>
      <Tabs label={cat.code} value={tab} onChange={setTab} tabs={(['general', 'services', 'loyalty', 'attributes', 'preview'] as const).map((x) => ({ id: x, label: t(`cat.tabs.${x}`) }))} />
      {tab === 'general' ? <General key={cat.id} cat={cat} onSaved={refresh} /> : null}
      {tab === 'services' ? <ServiceTemplates cat={cat} refresh={refresh} /> : null}
      {tab === 'loyalty' ? <LoyaltyTemplates cat={cat} refresh={refresh} /> : null}
      {tab === 'attributes' ? <Attributes cat={cat} refresh={refresh} /> : null}
      {tab === 'preview' ? <Preview cat={cat} /> : null}
    </div>
  );
}
